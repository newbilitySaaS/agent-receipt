export const defaultService = "http://10.0.0.144:9882";

export function endpoint(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
      || url.search || url.hash) return;
    return url.href;
  } catch {
    return;
  }
}

async function request<T>(
  url: string, operation: string, body: FormData | string,
  parse: (response: Response) => Promise<SpeechResult<T>>
): Promise<SpeechResult<T>> {
  const signal = AbortSignal.timeout(30000);
  let response: Response | undefined;
  try {
    response = await fetch(url, {
      method: "POST", body, signal, redirect: "error",
      headers: typeof body === "string" ? { "Content-Type": "application/json" } : undefined
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { error: `${operation}失败（HTTP ${response.status}）。` };
    }
    return await parse(response);
  } catch {
    if (signal.aborted) return { error: `${operation}超时，请稍后重试。` };
    if (!response) return { error: `无法连接${operation}服务，请检查地址和网络。` };
    return { error: `${operation}失败，无法读取服务返回的数据。` };
  }
}

export function recognize(url: string, recording: ArrayBuffer) {
  const form = new FormData();
  form.set("model", "sensevoice-int8");
  form.set("file", new Blob([recording], { type: "audio/webm;codecs=opus" }), "speech.webm");
  return request<string>(url, url.startsWith(defaultService + "/") ? "K1 语音识别" : "语音识别", form, async response => {
    const data = await response.json();
    if (typeof data?.text !== "string" || !data.text.trim()) {
      return { error: "语音识别失败，未识别到文字，请再说一次。" };
    }
    return { value: data.text.trim() };
  });
}

export function synthesize(url: string, text?: string) {
  const time = new Date().toLocaleTimeString("zh-CN", { hour: "numeric", minute: "numeric" });
  const body = JSON.stringify({
    model: "fish-s3-pro", voice: "筠有归", input: text ?? "你好，我在这里。现在是" + time,
    response_format: "wav"
  });
  return request<ArrayBuffer>(url, url.startsWith(defaultService + "/") ? "K1 语音合成" : "语音合成", body, async response => {
    const audio = await response.arrayBuffer();
    if (!audio.byteLength || response.headers.get("content-type")?.includes("json")) {
      return { error: "语音合成失败，未收到音频。" };
    }
    return { value: audio };
  });
}

export function answer({ chat, model }: Preferences, text: string) {
  const body = JSON.stringify({ model, messages: [{ role: "user", content: text }], stream: false });
  return request<string>(chat, "模型调用", body, async response => {
    const data = await response.json();
    const reply = data?.choices?.[0]?.message?.content;
    if (typeof reply !== "string" || !reply.trim()) return { error: "模型未返回文字回复。" };
    return { value: reply.trim() };
  });
}
