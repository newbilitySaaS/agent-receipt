export const defaultService = "http://10.0.0.144:9882";

export function serviceOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
      || url.pathname !== "/" || url.search || url.hash) return;
    return url.origin;
  } catch {
    return;
  }
}

async function request<T>(
  origin: string, operation: "识别" | "合成", path: string, body: FormData | string,
  parse: (response: Response) => Promise<SpeechResult<T>>
): Promise<SpeechResult<T>> {
  const signal = AbortSignal.timeout(30000);
  let response: Response | undefined;
  try {
    response = await fetch(origin + "/v1/audio/" + path, {
      method: "POST", body, signal, redirect: "error",
      headers: typeof body === "string" ? { "Content-Type": "application/json" } : undefined
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { error: `K1 语音${operation}失败（HTTP ${response.status}）。` };
    }
    return await parse(response);
  } catch {
    if (signal.aborted) return { error: `K1 语音${operation}超时，请稍后重试。` };
    if (!response) return { error: "无法连接 K1 语音服务，请检查地址、局域网和服务状态。" };
    return { error: `K1 语音${operation}失败，无法读取服务返回的数据。` };
  }
}

export function recognize(origin: string, recording: ArrayBuffer) {
  const form = new FormData();
  form.set("model", "sensevoice-int8");
  form.set("file", new Blob([recording], { type: "audio/webm;codecs=opus" }), "speech.webm");
  return request<string>(origin, "识别", "transcriptions", form, async response => {
    const data = await response.json();
    if (typeof data?.text !== "string" || !data.text.trim()) {
      return { error: "K1 语音识别失败，未识别到文字，请再说一次。" };
    }
    return { value: data.text.trim() };
  });
}

export function synthesize(origin: string) {
  const time = new Date().toLocaleTimeString("zh-CN", { hour: "numeric", minute: "numeric" });
  const body = JSON.stringify({
    model: "fish-s3-pro", voice: "筠有归", input: "你好，我在这里。现在是" + time,
    response_format: "wav"
  });
  return request<ArrayBuffer>(origin, "合成", "speech", body, async response => {
    const audio = await response.arrayBuffer();
    if (!audio.byteLength || response.headers.get("content-type")?.includes("json")) {
      return { error: "K1 语音合成失败，未收到音频。" };
    }
    return { value: audio };
  });
}
