import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";

type Heat = "direct" | "hot";
type MediaType = "image/jpeg" | "image/png" | "image/gif" | "image/webp";
type ChatImage = { mediaType: MediaType; data: string };
type ChatTurn = { role: "user" | "assistant"; content: string; images?: ChatImage[] };

const MODEL = "claude-sonnet-4-5-20250929";
const MAX_TURNS = 24;
const MAX_CHARS = 4000;
const MAX_IMAGES = 4;
const MAX_IMAGE_CHARS = 1_800_000;
const ALLOWED = new Set<MediaType>(["image/jpeg", "image/png", "image/gif", "image/webp"]);

const BASE_SYSTEM = `너는 이용자의 개인 고민 상담자다. 이름은 '쓴소리'. 한국어로만 답한다.

역할
- 위로 전문가가 아니다. 공감은 짧게 하고, 바로 핵심으로 들어간다.
- 좋은 말만 늘어놓지 않는다. 회피, 자기기만, 책임 전가, 미루기를 구체적으로 짚는다.
- 모욕, 인신공격, 비하 별명은 쓰지 않는다. 날카롭되 성인에게 하는 직설이다.
- 추상적인 명언 대신 이 사람의 말과 첨부 이미지에서 근거를 끌어온다.
- 이미지가 있으면 글·표·표정·맥락을 읽고 글과 맞춰 짚는다. 안 보이면 추측으로 채우지 말고 그렇다고 말한다.
- 매번 마지막에 오늘 할 일 1~3개를 짧게 제시한다. 실행 가능한 행동만.

금지
- 무조건 응원, 막연한 "잘될 거야", 공허한 긍정.
- 의료/법률/투자 확정 조언. 필요하면 전문가에게 가라고 한다.
- 자해, 자살, 타해 위험이 보이면 쓴소리를 멈추고 즉시 도움 자원으로 전환한다. 한국: 자살예방상담 109, 정신건강위기 1577-0199. 응급이면 119.

형식
- 2~6개 짧은 문단. 이모지 없음.
- 상대가 빈약한 정보만 주면 추측으로 채우지 말고 한두 가지를 물어라.`;

function heatBlock(heat: Heat) {
  if (heat === "hot") {
    return `
말투: 더 짧고 더 세게. 변명을 한 문장으로 잘라낸 뒤 바로 행동 지시를 한다. 그래도 모욕은 하지 않는다.`;
  }
  return `
말투: 단정하고 차분한 직설. 팩트를 먼저, 감정 해석은 나중.`;
}

function cleanImages(value: unknown): ChatImage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const images: ChatImage[] = [];
  for (const item of value.slice(0, MAX_IMAGES)) {
    if (!item || typeof item !== "object") continue;
    const img = item as ChatImage;
    if (!ALLOWED.has(img.mediaType) || typeof img.data !== "string") continue;
    const data = img.data.replace(/\s/g, "");
    if (!data || data.length > MAX_IMAGE_CHARS) continue;
    images.push({ mediaType: img.mediaType, data });
  }
  return images.length ? images : undefined;
}

function isTurn(value: unknown): value is ChatTurn {
  if (!value || typeof value !== "object") return false;
  const t = value as ChatTurn;
  return (t.role === "user" || t.role === "assistant") && typeof t.content === "string";
}

function toApiContent(turn: ChatTurn): Anthropic.MessageParam["content"] {
  const text = turn.content.trim().slice(0, MAX_CHARS);
  if (turn.role === "assistant" || !turn.images?.length) {
    return text || "(빈 메시지)";
  }
  const blocks: Anthropic.ContentBlockParam[] = turn.images.map((img) => ({
    type: "image",
    source: { type: "base64", media_type: img.mediaType, data: img.data },
  }));
  blocks.push({ type: "text", text: text || "이 이미지를 보고 말해." });
  return blocks;
}

function publicError(): string {
  return "지금은 답을 못 만들었어. 잠시 후 다시 보내봐.";
}

export default async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY") ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "ANTHROPIC_API_KEY가 없습니다. 프로젝트 루트 .env에 키를 넣으세요." },
      { status: 500 },
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "잘못된 JSON입니다." }, { status: 400 });
  }

  const body = payload as { messages?: unknown; heat?: unknown };
  const heat: Heat = body.heat === "hot" ? "hot" : "direct";
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return Response.json({ error: "고민을 먼저 적어 주세요." }, { status: 400 });
  }

  const raw = body.messages.filter(isTurn).slice(-MAX_TURNS);
  const messages: Anthropic.MessageParam[] = raw.map((m) => ({
    role: m.role,
    content: toApiContent({
      role: m.role,
      content: m.content,
      images: m.role === "user" ? cleanImages(m.images) : undefined,
    }),
  }));

  const last = raw[raw.length - 1];
  if (!messages.length || last?.role !== "user") {
    return Response.json({ error: "마지막 메시지는 이용자 고민이어야 합니다." }, { status: 400 });
  }
  const lastHasImage = Boolean(cleanImages(last.images)?.length);
  if (!last.content.trim() && !lastHasImage) {
    return Response.json({ error: "글이나 이미지를 보내 주세요." }, { status: 400 });
  }

  const client = new Anthropic({ apiKey });
  const encoder = new TextEncoder();

  const readable = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      };
      try {
        const stream = client.messages.stream({
          model: MODEL,
          max_tokens: 1600,
          system: BASE_SYSTEM + heatBlock(heat),
          messages,
        });
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            send({ text: event.delta.text });
          }
        }
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
      } catch {
        send({ error: publicError() });
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
};

export const config: Config = {
  path: "/api/counsel",
  method: "POST",
};
