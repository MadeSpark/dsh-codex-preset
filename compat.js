// Scoped prompt trimming and update-resilient preset registration for Codex PTC.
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
// the assembly belongs to the Codex PTC preset, recognised by its persona
// prefix. Other presets are untouched.

import fs from 'node:fs'
import * as yaml from 'js-yaml'

export const name = 'wb-prompt-compat'

export const inject = ['systemPrompt', 'agentPresets']

/** Section registered per Agent by the host `file-reference-local` plugin. */
const DROPPED = new Set(['context:file-reference'])

/** Persona prefix that identifies the preset this module repairs. */
const PREFIX = fs.readFileSync(new URL('./persona/prefix.md', import.meta.url), 'utf8')
const SUFFIX = fs.readFileSync(new URL('./persona/suffix.md', import.meta.url), 'utf8')
const MARKERS = [
  'You are Codex, a coding agent.',
]

const BASE_PRESET = 'ptc'
const PRESET_ID = 'codex-ptc'
const PRESET_NAME = 'Codex PTC'
const PRESET_DESCRIPTION = 'Codex 极简工作风格，保留完整 PTC SDK、技能与分派指南。'
const PERSONA_PLUGIN = '@deepseek-ai/dsh-persona'

/** YAML dialect that preserves the Loader's `!!js` expression values. */
const JsExpr = new yaml.Type('tag:yaml.org,2002:js', {
  kind: 'scalar',
  resolve: (data) => typeof data === 'string',
  construct: (data) => ({ __jsExpr: data }),
  predicate: (value) => value instanceof Object && '__jsExpr' in value,
  represent: (value) => value.__jsExpr,
})
const entryListSchema = yaml.JSON_SCHEMA.extend(JsExpr)

const RETRY_MS = 100
const MAX_RETRIES = 300

/**
 * Replace the shipped PTC persona with the Codex persona. Every other row is
 * taken from whichever DSH runtime is actually running.
 * @param rows - plugin rows parsed from the shipped `ptc` declaration.
 * @returns rows for the derived `codex-ptc` declaration.
 */
function withCodexPersona(rows) {
  let found = false
  const mapped = rows.map((row) => {
    if (row && row.name === PERSONA_PLUGIN) {
      found = true
      const config = row.config && typeof row.config === 'object' ? row.config : {}
      return { ...row, config: { ...config, prefix: PREFIX, suffix: SUFFIX } }
    }
    return row
  })
  if (!found) {
    mapped.unshift({
      id: 'persona',
      name: PERSONA_PLUGIN,
      config: { prefix: PREFIX, suffix: SUFFIX },
    })
  }
  return mapped
}

/**
 * Whether waiting for the shipped preset or for an old registration to unload
 * can still succeed.
 * @param error - failure from `readDocument` or `register`.
 * @returns true for transient not-found/duplicate failures.
 */
function retryable(error) {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('agent-preset/not-found')
    || message.includes('Unknown agent preset')
    || message.includes('Duplicate agent preset')
}

/**
 * Mount the prompt repair and derive `codex-ptc` from the current runtime's
 * shipped `ptc` preset.
 * @param ctx - the host scope context.
 */
export function apply(ctx) {
  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const result = await next()
    const sections = result?.sections
    if (!Array.isArray(sections) || sections.length === 0) return result
    const persona = sections.find((s) => s.name === 'deployment:persona-prefix')
    const text = typeof persona?.text === 'string' ? persona.text : ''
    const ours = MARKERS.some((marker) => text.startsWith(marker))
    if (!ours) return result
    const kept = sections.filter((s) => !DROPPED.has(s.name))
    if (kept.length === sections.length) return result
    return { ...result, sections: kept }
  })

  let stopped = false
  let timer
  let retries = 0
  let unregister

  const stop = () => {
    stopped = true
    if (timer !== undefined) clearTimeout(timer)
    if (unregister !== undefined) {
      const dispose = unregister
      unregister = undefined
      void dispose().catch(() => {})
    }
  }
  ctx.on('dispose', stop)

  const tryRegister = async () => {
    if (stopped) return
    try {
      // Public roster API: the shipped preset may itself change every release.
      const base = await ctx.agentPresets.readDocument(BASE_PRESET)
      const rows = yaml.load(base.content, { schema: entryListSchema })
      if (!Array.isArray(rows)) throw new Error(`Preset ${BASE_PRESET} did not yield a plugin list`)
      const dispose = await ctx.agentPresets.register({
        id: PRESET_ID,
        name: PRESET_NAME,
        description: PRESET_DESCRIPTION,
        order: 4,
        plugins: withCodexPersona(rows),
      })
      if (stopped) {
        await dispose()
        return
      }
      unregister = dispose
      ctx.logger?.info?.(`[${name}] 已从当前运行时的 ${BASE_PRESET} 预设派生 ${PRESET_ID}`)
    } catch (error) {
      if (stopped) return
      if (retryable(error) && retries < MAX_RETRIES) {
        retries += 1
        timer = setTimeout(tryRegister, RETRY_MS)
        return
      }
      ctx.logger?.warn?.(`[${name}] 无法派生 ${PRESET_ID}：${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    }
  }

  // Do not await Host Loader settlement from inside a Host row. Deferring also
  // gives the shipped presets time to register before the clone is derived.
  timer = setTimeout(tryRegister, 0)
}
