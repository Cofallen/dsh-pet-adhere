/**
 * 交互台词池：单击、双击、贴边、脱离、贴边探头各一组。
 * 只放文案与取词工具，不碰 DOM 与状态——由 drag 驱动在对应时机取一句交给气泡。
 * @module dsh-pet/src/client/pet/lines
 */

/** 单击：随便应一声。 */
export const CLICK_LINES: readonly string[] = [
  '戳我干嘛，鱼鳞都要掉啦。',
  '唔……这条鱼正在思考，别打断。',
  '嗯？吃的？是吃的吗！',
  '摸一下要记一笔的哦。',
  '再戳我就把魔方藏起来。',
];

/** 双击：比单击更重的回应。 */
export const DOUBLE_LINES: readonly string[] = [
  '两下！记账要收双倍小鱼干。',
  '被摸了两下，感觉整个人都要浮起来了。',
  '好啦好啦，我醒了，别戳了。',
  '双击是「开饭」的意思吧？一定是吧。',
];

/** 贴边：吸住的那一刻。 */
export const DOCK_LINES: readonly string[] = [
  '贴在边上，谁也别想挤我下去。',
  '这里风小，适合打盹。',
  '靠边站好，我就是这条桌沿的守卫。',
];

/** 贴边后点一下：探头。 */
export const DOCK_PEEK_LINES: readonly string[] = [
  '探头——还有小鱼干吗？',
  '啵！贴着边也能陪你。',
  '再点一下就下来了，真的。',
];

/** 脱离边缘。 */
export const UNDOCK_LINES: readonly string[] = [
  '好，我下来了。',
  '边缘的风景看够了，回来陪你。',
  '让让，肥鱼要上岸了。',
];

/**
 * 从池里随机取一句。
 *
 * @param pool - 台词池。
 * @returns 一句文案；池为空时返回空串（调用方据此跳过气泡）。
 */
export function pickLine(pool: readonly string[]): string {
  if (!pool.length) return '';
  return pool[Math.floor(Math.random() * pool.length)] ?? '';
}
