export type Heat = "direct" | "hot";

export type ChatImage = {
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  data: string;
};

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
  images?: ChatImage[];
};

export async function streamCounsel(
  messages: ChatTurn[],
  heat: Heat,
  onDelta: (text: string) => void,
): Promise<void> {
  const res = await fetch("/api/counsel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, heat }),
  });

  if (!res.ok) {
    let message = "요청에 실패했습니다.";
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      /* keep default */
    }
    throw new Error(message);
  }

  if (!res.body) {
    throw new Error("응답을 읽을 수 없습니다.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const data = line.slice(6).trim();
      if (data === "[DONE]") return;
      const parsed = JSON.parse(data) as { text?: string; error?: string };
      if (parsed.error) throw new Error(parsed.error);
      if (parsed.text) onDelta(parsed.text);
    }
  }
}
