// Scoped prompt trimming for the WorkBuddy and Codex PTC presets.
//
// Measured 2026-10-27 on deepseek-v4.1-flash through the reverse-proxy hub:
// exactly one prompt section trips the upstream channel verifier (code 11128) —
// `context:file-reference`, the "@ paths are files the user referenced"
// paragraph registered per Agent by the HOST plugin
// `@deepseek-ai/dsh-file-reference-local`. Removing only that section turns the
// failing 69,878-character request into HTTP 200 3/3, while the remaining
// persona, agent-team policy, tool hints and the 65k-character generated SDK
// stay accepted. Dropping anything else instead still fails.
//
// Two shapes were tried and rejected before this one:
//   - registering same-named empty sections from the preset scope: a section
//     registered by a plugin the preset itself mounts lives in that same scope
//     and a duplicate registration throws, which fails the whole preset
//     activation (that is what produced the "加载失败" badges);
//   - shadowing a section registered through `agent.ctx`: the Agent layer wins
//     over the preset layer, so the original text survives.
//
// This module therefore mounts once at HOST level, listens to the
// `system-prompt/assemble` waterfall (dispatch reaches every descendant scope),
// and removes the offending section from the finished assembly — but only when
// the assembly belongs to one of these two presets, recognised by their own
// persona prefix. Other presets are untouched.
export const name = 'wb-prompt-compat';

export const inject = ['systemPrompt'];

/** Section registered per Agent by the host `file-reference-local` plugin. */
const DROPPED = new Set(['context:file-reference']);

/** Persona prefixes that identify the two presets this module repairs. */
const MARKERS = [
  'You are Codex, a coding agent.',
  'This conversation is powered by',
];

/**
 * Remove the offending section from assemblies owned by the repaired presets.
 * @param ctx - the host scope context.
 */
export function apply(ctx) {
  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const result = await next();
    const sections = result?.sections;
    if (!Array.isArray(sections) || sections.length === 0) return result;
    const persona = sections.find((s) => s.name === 'deployment:persona-prefix');
    const text = typeof persona?.text === 'string' ? persona.text : '';
    const ours = MARKERS.some((marker) => text.startsWith(marker));
    if (!ours) return result;
    const kept = sections.filter((s) => !DROPPED.has(s.name));
    if (kept.length === sections.length) return result;
    return { ...result, sections: kept };
  });
}
