const MIN_WINDOW_MS = 250;
const MIN_EVENTS = 4;
const MIN_TOKENS = 16;
const USAGE_RATIO = [
    0.5,
    2
];
export const USAGE_GRACE_MS = 1500;
export async function readBefore(reader, deadline) {
    if (deadline === Infinity) return reader.read();
    let clear = ()=>{};
    const expired = new Promise((resolve)=>{
        const timer = setTimeout(resolve, Math.max(0, deadline - performance.now()));
        clear = ()=>clearTimeout(timer);
    });
    try {
        return await Promise.race([
            reader.read(),
            expired
        ]);
    } finally{
        clear();
    }
}
export function estimateTokens(text) {
    let tokens = 0;
    for (const [part] of text.matchAll(/ ?\p{L}+|\p{N}+|\s+|[^\s\p{L}\p{N}]+/gu)){
        tokens += /\p{N}/u.test(part) ? Math.ceil(part.length / 3) : /\p{L}/u.test(part) ? Math.ceil(part.length / 4) : 1;
    }
    return tokens;
}
function outputUsage(value) {
    const usage = value && typeof value === 'object' ? value : {};
    if (typeof usage.candidatesTokenCount === 'number' && usage.candidatesTokenCount > 0) return {
        output: usage.candidatesTokenCount,
        reasoning: 0
    };
    const output = usage.completion_tokens ?? usage.output_tokens;
    if (typeof output !== 'number' || output <= 0) return undefined;
    const reasoning = (usage.completion_tokens_details ?? usage.output_tokens_details)?.reasoning_tokens;
    return {
        output,
        reasoning: typeof reasoning === 'number' ? reasoning : undefined
    };
}
export function throughputMeter(startedAt = performance.now()) {
    let text = '', events = 0, reasoningAt, firstAt = 0, firstLength = 0, lastAt = 0;
    return {
        reasoning () {
            reasoningAt ??= performance.now();
        },
        update (value) {
            if (value.length <= text.length) return;
            const now = performance.now();
            if (!events) {
                firstAt = now;
                firstLength = value.length;
            }
            text = value;
            lastAt = now;
            events++;
        },
        result (usage) {
            if (!events) return undefined;
            const ttftMs = firstAt - startedAt;
            const total = estimateTokens(text), share = (total - estimateTokens(text.slice(0, firstLength))) / total;
            const reported = outputUsage(usage), covers = (count)=>count >= USAGE_RATIO[0] * total;
            const plausible = (count)=>covers(count) && count <= USAGE_RATIO[1] * total;
            let tokens = total * share, windowMs = lastAt - firstAt, estimated = true;
            if (reported?.reasoning !== undefined) {
                const visible = reported.output - reported.reasoning;
                if (plausible(visible)) {
                    tokens = visible * share;
                    estimated = false;
                }
            } else if (reported && reasoningAt !== undefined && reasoningAt < firstAt) {
                if (covers(reported.output)) {
                    tokens = reported.output;
                    windowMs = lastAt - reasoningAt;
                    estimated = false;
                }
            } else if (reported && plausible(reported.output)) {
                tokens = reported.output * share;
                estimated = false;
            }
            if (events < MIN_EVENTS || windowMs < MIN_WINDOW_MS || tokens < MIN_TOKENS) return {
                ttftMs
            };
            return {
                ttftMs,
                tokensPerSecond: tokens * 1000 / windowMs,
                ...estimated ? {
                    estimated
                } : {}
            };
        }
    };
}
