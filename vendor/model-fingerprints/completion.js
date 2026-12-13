import { numberRun, parseNumbers } from './fingerprint-core.js';
import { readBefore, USAGE_GRACE_MS } from './throughput.js';
const coded = (message, code, extra)=>Object.assign(new Error(message), {
        code
    }, extra);
function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function object(value) {
    return isObject(value) ? value : {};
}
function array(value) {
    return Array.isArray(value) ? value.map(object) : [];
}
function string(value) {
    return typeof value === 'string' ? value : '';
}
function outputText(response) {
    const parts = array(response.output).filter((x)=>x.type === 'message').flatMap((x)=>array(x.content));
    if (parts.some((x)=>x.type === 'refusal')) throw coded('渠道拒绝了此请求', 'refused');
    return parts.filter((x)=>x.type === 'output_text').map((x)=>string(x.text)).join('');
}
const GEMINI_BLOCK_REASONS = [
    'SAFETY',
    'RECITATION',
    'BLOCKLIST',
    'PROHIBITED_CONTENT',
    'SPII',
    'MODEL_ARMOR',
    'IMAGE_SAFETY',
    'IMAGE_PROHIBITED_CONTENT',
    'IMAGE_RECITATION'
];
export function geminiContent(response) {
    const candidates = array(response.candidates);
    const candidate = candidates.find((item)=>item.index === 0) ?? candidates.find((item)=>item.index === undefined);
    const parts = array(object(candidate?.content).parts);
    const blocked = string(object(response.promptFeedback).blockReason);
    let finish = string(candidate?.finishReason);
    if (blocked && blocked !== 'BLOCK_REASON_UNSPECIFIED' || GEMINI_BLOCK_REASONS.includes(finish)) finish = 'content_filter';
    else if (finish === 'STOP') finish = 'stop';
    else if (finish === 'MAX_TOKENS') finish = 'length';
    else if (finish === 'FINISH_REASON_UNSPECIFIED') finish = '';
    return {
        text: parts.filter((part)=>part.thought !== true).map((part)=>string(part.text)).join(''),
        thinking: parts.some((part)=>part.thought === true),
        finish
    };
}
export async function readCompletion(response, format, onText, onProgress, maxNumbers, meter) {
    let text = '', raw = '', finish = '', terminal = false, ended = false, capped = false;
    let responseModel, responseId, providerReported, usage;
    const snapshot = ()=>({
            text,
            responseModel,
            responseId,
            usage,
            providerReported,
            finishReason: finish || undefined,
            capped,
            completion: terminal && [
                'stop',
                'end_turn',
                'completed'
            ].includes(finish) ? 'complete' : [
                'length',
                'max_tokens',
                'incomplete',
                'max_output_tokens'
            ].includes(finish) || ended && !terminal && text.length > 0 ? 'truncated' : 'unknown'
        });
    const report = ()=>onProgress?.(snapshot());
    const metadata = (value)=>{
        const d = object(value);
        const model = format === 'gemini' ? d.modelVersion : d.model;
        const id = format === 'gemini' ? d.responseId : d.id;
        if (typeof model === 'string') responseModel = model;
        if (typeof id === 'string') responseId = id;
        if (typeof d.provider === 'string') providerReported = d.provider;
        else if (format === 'responses' && !providerReported) {
            const endpoints = object(object(d.openrouter_metadata).endpoints);
            const selected = array(endpoints.available).find((endpoint)=>endpoint.selected === true);
            if (typeof selected?.provider === 'string') providerReported = selected.provider;
        }
        if (format === 'gemini' && d.usageMetadata) usage = {
            ...object(usage),
            ...object(d.usageMetadata)
        };
        else if (d.usage) usage = d.usage;
    };
    const appendNumbers = numberRun(maxNumbers);
    const emit = (part)=>{
        if (meter) meter.update(raw += part);
        if (capped) return;
        text += part;
        onText?.(text);
        report();
        if (maxNumbers === undefined) return;
        const numbers = appendNumbers(part);
        if (numbers.length >= maxNumbers) {
            text = numbers.slice(0, maxNumbers).join(', ');
            capped = true;
        }
    };
    try {
        if (!response.ok) {
            let d;
            try {
                d = object(await response.json());
            } catch  {
                throw coded(`代理不可用（HTTP ${response.status}），请确认站点包含 API 代理函数`, 'proxy_unavailable', {
                    httpStatus: response.status
                });
            }
            metadata(d);
            const error = object(d.error);
            throw coded(`HTTP ${response.status}：${string(error.message) || string(d.message) || '请求失败'}`, error.code === 'upstream_not_api' ? 'upstream_not_api' : 'http', {
                httpStatus: response.status
            });
        }
        if (!response.headers.get('content-type')?.includes('text/event-stream')) {
            let d;
            try {
                d = object(await response.json());
            } catch  {
                throw coded('接口未返回 JSON 或 SSE，请检查部署是否包含 API Function', 'not_json');
            }
            metadata(d);
            if (format === 'responses') {
                text = outputText(d);
                finish = string(d.status);
                terminal = d.status === 'completed';
            } else if (format === 'anthropic') {
                text = array(d.content).filter((x)=>x.type === 'text').map((x)=>string(x.text)).join('');
                finish = string(d.stop_reason);
                terminal = true;
            } else if (format === 'gemini') {
                if (d.error) throw coded(string(object(d.error).message) || '上游调用失败', 'http');
                const content = geminiContent(d);
                text = content.text;
                finish = content.finish;
                terminal = !!finish;
            } else {
                const c = array(d.choices)[0] ?? {}, message = object(c.message);
                text = string(message.content);
                finish = message.refusal ? 'refusal' : string(c.finish_reason);
                terminal = true;
            }
            onText?.(text);
            report();
        } else {
            if (!response.body) throw coded('接口未返回流式正文', 'no_stream_body');
            const reader = response.body.getReader(), decoder = new TextDecoder();
            let buffer = '';
            const event = (frame)=>{
                const payload = frame.split('\n').filter((l)=>l.startsWith('data:')).map((l)=>l.slice(5).replace(/^ /, '')).join('\n');
                if (!payload) return;
                if (payload.trim() === '[DONE]') {
                    terminal = true;
                    report();
                    return;
                }
                let d;
                try {
                    d = object(JSON.parse(payload));
                } catch  {
                    throw coded('流式数据不是有效的 JSON', 'bad_stream_json');
                }
                const previousUsage = usage;
                metadata(d);
                metadata(d.response);
                if (d.error || d.type === 'error') throw coded(string(object(d.error).message) || string(d.message) || '上游流式调用失败', 'upstream_stream_error');
                if (format === 'openai') {
                    const choices = array(d.choices), c = choices.find((c)=>c.index === 0) ?? choices[0] ?? {}, delta = object(c.delta);
                    if (delta.reasoning_content || delta.reasoning) meter?.reasoning();
                    if (delta.refusal) throw coded('渠道拒绝了此请求', 'refused');
                    if (c.finish_reason) finish = string(c.finish_reason);
                    if (typeof delta.content === 'string') emit(delta.content);
                } else if (format === 'anthropic') {
                    const block = object(d.content_block), delta = object(d.delta);
                    if (d.type === 'message_start') metadata(d.message);
                    if (block.type === 'thinking' || block.type === 'redacted_thinking' || delta.type === 'thinking_delta') meter?.reasoning();
                    if (d.type === 'content_block_start' && block.type === 'text' && block.text) emit(string(block.text));
                    if (d.type === 'content_block_delta' && delta.type === 'text_delta') emit(string(delta.text));
                    if (d.type === 'message_delta') {
                        finish = string(delta.stop_reason) || finish;
                        usage = {
                            ...object(previousUsage),
                            ...object(d.usage)
                        };
                    }
                    if (d.type === 'message_stop') terminal = true;
                } else if (format === 'gemini') {
                    const content = geminiContent(d);
                    if (content.thinking) meter?.reasoning();
                    if (content.finish) {
                        finish = content.finish;
                        terminal = true;
                    }
                    if (content.text && finish !== 'content_filter') emit(content.text);
                } else {
                    if (string(d.type).startsWith('response.reasoning')) meter?.reasoning();
                    if (d.type === 'response.output_text.delta') emit(string(d.delta));
                    if (string(d.type).startsWith('response.refusal.')) throw coded('渠道拒绝了此请求', 'refused');
                    if (d.type === 'response.output_item.done') {
                        const fallback = outputText({
                            output: [
                                d.item
                            ]
                        });
                        if (!text && fallback) emit(fallback);
                    }
                    const type = string(d.type), response = object(d.response);
                    if ([
                        'response.completed',
                        'response.failed',
                        'response.incomplete'
                    ].includes(type)) {
                        finish = string(response.status) || type.slice(9);
                        terminal = type === 'response.completed';
                        const full = outputText(response);
                        if (full && !capped) {
                            text = full;
                            onText?.(text);
                        }
                        report();
                        if (!terminal) throw coded(string(object(response.error).message) || 'Responses 输出未完整结束', 'responses_incomplete');
                    }
                }
                report();
            };
            let deadline = Infinity, previousCR = false;
            try {
                while (!terminal && performance.now() < deadline) {
                    const chunk = await readBefore(reader, deadline);
                    if (!chunk) break;
                    const { done, value } = chunk;
                    let part = done ? decoder.decode() : decoder.decode(value, { stream: true });
                    // Normalize once for both frame boundaries and data fields.
                    if (part) {
                        if (previousCR && part.startsWith('\n')) part = part.slice(1);
                        previousCR = part.endsWith('\r');
                        buffer += part.replace(/\r\n?/g, '\n');
                    }
                    let boundary;
                    while (!terminal && (boundary = buffer.indexOf('\n\n')) !== -1) {
                        event(buffer.slice(0, boundary));
                        buffer = buffer.slice(boundary + 2);
                        if (capped && deadline === Infinity) deadline = performance.now() + USAGE_GRACE_MS;
                    }
                    if (done) {
                        if (!terminal && buffer.trim()) event(buffer);
                        break;
                    }
                }
            } finally{
                void reader.cancel().catch(()=>{});
                reader.releaseLock();
            }
        }
        ended = true;
        if ([
            'refusal',
            'content_filter'
        ].includes(finish)) throw coded('渠道拒绝了此请求', 'refused');
        if (snapshot().completion !== 'complete') throw coded('输出未完整结束，本条不计入检测或入库', 'incomplete');
        if (maxNumbers !== undefined && !capped) {
            const numbers = parseNumbers(text);
            if (numbers.length > maxNumbers) {
                text = numbers.slice(0, maxNumbers).join(', ');
                capped = true;
            }
        }
        if (!text) throw coded('输出未完整结束，本条不计入检测或入库', 'incomplete');
        return snapshot();
    } catch (error) {
        ended = true;
        report();
        const failure = error instanceof Error ? error : new Error(String(error));
        Object.assign(failure, {
            completionDetails: {
                ...snapshot(),
                finish,
                terminal
            }
        });
        throw failure;
    }
}
