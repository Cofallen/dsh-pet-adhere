'use strict';
/**
 * 与宿主的唯一通道：bridge 模式把渲染端请求写成协议行走 stdout，再开一个本地端口收宿主应答；
 * 非 bridge（手动 start-desktop / 独立应用）退回 HTTP 直连。
 *
 * 回调地址与待应答表由本模块独占，调用方只问 callbackUrl()、只发 hostRequest()。
 * @module dsh-pet/runtime/electron-helper/main/bridge
 */

const fsPromises = require('node:fs/promises');
const path = require('node:path');
const { parseRange } = require('../range.js');

const BUNDLED_WEBM = path.resolve(__dirname, '../../../assets/webm');
// 横向边界取内置悬空和待机两段 WebM 的全帧 alpha 并集，覆盖抬起和放下的过渡。
const DRAG_OUTLINES = new Map([['被鼠标拖拽悬空反馈', [193, 454]]]);
// 每个内置素材的全帧 alpha 投影（含 2 像素容差）：x−y 最小/最大，x+y 最小/最大。
const DOCK_PROJECTIONS = new Map([
  ['待机呼吸休闲', [-130, 293, 336, 719]],
  ['点击回应-开心跃动', [-83, 407, 236, 768]],
  ['点击回应-害羞惊讶', [-110, 282, 173, 761]],
  ['点击回应-傲娇生气', [-92, 309, 334, 721]],
  ['点击回应-挠痒咯咯笑', [-78, 311, 350, 720]],
  ['点击回应-元气挥手', [-75, 296, 324, 764]],
  ['工作状态-思考冒泡', [-125, 369, 306, 762]],
  ['工作状态-忙碌点按', [-69, 411, 190, 726]],
  ['工作状态-清点归档', [-59, 285, 331, 712]],
  ['工作状态-原地踱步张望', [-81, 292, 222, 725]],
  ['工作状态-雀跃庆祝', [-84, 388, 222, 759]],
  ['工作状态-垂头叹气冒汗', [-76, 280, 234, 732]],
  ['碎碎念-擦桌碎碎念', [-81, 279, 321, 755]],
  ['碎碎念-发呆碎碎念', [-78, 285, 334, 749]],
  ['碎碎念-对屏碎碎念', [-62, 290, 327, 721]],
  ['睡觉-开始', [-101, 296, 340, 758]],
  ['睡觉-循环', [-113, 229, 179, 748]],
  ['睡觉-起来', [-149, 291, 334, 782]],
]);

/**
 * 造 bridge 通道。
 *
 * @param deps.isBridge - 是否由宿主以 bridge 模式拉起。
 * @param deps.prefix - 协议行前缀（与宿主 helper-process 的 prefix 一致）。
 * @param deps.origin - 非 bridge 模式下的宿主 HTTP 源。
 * @param deps.token - 独立应用的访问凭据（只进请求头）。
 */
function createBridge({ isBridge, prefix, origin, token }) {
  let bridgeSeq = 0;
  /** id -> {resolve, reject}：一个请求对应宿主的一次回调应答 */
  const bridgePending = new Map();
  let bridgeCallbackUrl = '';

  /** 渲染端请求 → 宿主（请求行带回调 URL）；返回宿主应答（{status, contentType?, body?, file?}），超时抛错 */
  function bridgeRequest(method, url, body) {
    return new Promise((resolve, reject) => {
      const id = ++bridgeSeq;
      bridgePending.set(id, { resolve, reject });
      process.stdout.write(prefix + JSON.stringify({ id, method, url, body, cb: bridgeCallbackUrl }) + '\n');
      // 宿主若长期不应答（进程退出/宿主动作挂起）不无限挂起：45s 兜底（LLM 生成最长 30-60s）
      setTimeout(() => {
        const p = bridgePending.get(id);
        if (!p) return;
        bridgePending.delete(id);
        p.reject(new Error('bridge request timeout'));
      }, 45000).unref?.();
    });
  }

  /** 把宿主回调应答（{id, status, ...}）派发给对应请求 */
  function bridgeResolve(resp) {
    const p = resp && bridgePending.get(resp.id);
    if (!p) return;
    bridgePending.delete(resp.id);
    p.resolve(resp);
  }

  /** 本地回调服务器：宿主把应答 POST 到这里（127.0.0.1 随机端口，绕开 stdin/DSH 闸门） */
  function startBridgeCallback() {
    const http = require('node:http');
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST' || req.url !== '/respond') {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('dsh-pet: not found');
        return;
      }
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        try {
          bridgeResolve(JSON.parse(raw));
          res.writeHead(200, { 'content-type': 'text/plain' });
          res.end('ok');
        } catch {
          res.writeHead(400, { 'content-type': 'text/plain' });
          res.end('dsh-pet: bad payload');
        }
      });
      req.on('error', () => {
        res.writeHead(400, { 'content-type': 'text/plain' });
        res.end('dsh-pet: bad payload');
      });
    });
    server.on('error', (e) => {
      console.error('[dsh-pet-desktop-helper] bridge callback server error:', String(e && e.message ? e.message : e));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      bridgeCallbackUrl = 'http://127.0.0.1:' + (addr && typeof addr === 'object' ? addr.port : 0) + '/respond';
      console.error('[dsh-pet-desktop-helper] bridge callback: ' + bridgeCallbackUrl);
    });
    return server;
  }

  /** 处理一个渲染端请求：拼宿主请求行 → 等应答 → 组装 Response（素材读盘） */
  async function handleBridgeRequest(request) {
    const url = new URL(request.url); // dsh-pet-bridge://dsh-pet/dsh-pet-7340/...
    const method = request.method || 'GET';
    let body;
    // PATCH 也带体（待办的部分更新）：漏读会让宿主收到空体，把一次正常修改当成坏 JSON。
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      body = await request.text();
    }
    const resp = await bridgeRequest(method, url.pathname + url.search, body);
    const headers = { 'access-control-allow-origin': '*' }; // 渲染端页面是 file:// 源，scheme 跨源需 CORS
    if (resp.contentType) headers['content-type'] = resp.contentType;
    if (resp.file) {
      const dragBounds = url.searchParams.has('drag-bounds');
      if ((dragBounds || url.searchParams.has('dock-bounds')) && url.pathname.startsWith('/dsh-pet-7340/thumb/')) {
        const [resolved, bundled] = await Promise.all([
          fsPromises.realpath(resp.file).catch(() => null),
          fsPromises.realpath(BUNDLED_WEBM).catch(() => null),
        ]);
        const outlines = dragBounds ? DRAG_OUTLINES : DOCK_PROJECTIONS;
        const projection =
          resolved && path.dirname(resolved) === bundled ? outlines.get(path.basename(resolved, '.webm')) : null;
        return new Response(JSON.stringify(projection ?? null), {
          headers: { ...headers, 'content-type': 'application/json' },
        });
      }
      // 素材：直接读盘返回（宿主已解析好绝对路径）。视频会中途按 `Range: bytes=N-` 补数据，
      // 回整份会让播放器把整份当后半段拼，解到错位处提前 ended（动作被截断）。
      try {
        const data = await fsPromises.readFile(resp.file);
        const decision = parseRange(request.headers.get('range'), data.length);
        if (decision === 'unsatisfiable') {
          return new Response(null, {
            status: 416,
            headers: { ...headers, 'content-range': `bytes */${data.length}`, 'accept-ranges': 'bytes' },
          });
        }
        if (decision !== null) {
          const slice = data.subarray(decision.start, decision.end + 1);
          return new Response(new Uint8Array(slice), {
            status: 206,
            headers: {
              ...headers,
              'content-length': String(slice.length),
              'content-range': `bytes ${decision.start}-${decision.end}/${data.length}`,
              'accept-ranges': 'bytes',
            },
          });
        }
        return new Response(new Uint8Array(data), {
          status: resp.status || 200,
          headers: { ...headers, 'content-length': String(data.length), 'accept-ranges': 'bytes' },
        });
      } catch (e) {
        console.error('[dsh-pet-desktop-helper] bridge file read failed:', resp.file, e);
        return new Response('dsh-pet: asset read failed', { status: 500, headers });
      }
    }
    return new Response(resp.body ?? '', { status: resp.status || 200, headers });
  }

  /** 与宿主 handlePetRoute 通信：bridge 模式走管道，手动 start-desktop 流退回 HTTP 直连 */
  async function hostRequest(method, url, body) {
    if (isBridge) return bridgeRequest(method, url, body);
    const resp = await fetch(origin + url, {
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { 'X-DSH-Pet-Token': token } : {}),
      },
      body,
    });
    return { status: resp.status, body: await resp.text() };
  }

  return {
    hostRequest,
    handle: handleBridgeRequest,
    startCallback: startBridgeCallback,
    callbackUrl: () => bridgeCallbackUrl,
  };
}

module.exports = { createBridge };
