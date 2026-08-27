# 쓴소리

좋은 말만 해주지 않는 개인 고민 상담 SPA. Claude가 회피와 자기기만을 짚고, 매 답변 끝에 오늘 할 일을 남긴다.

TypeScript + Vite + React로 만든 단일 페이지 앱이고, Claude 호출은 Netlify Function에서만 한다.

## 기능

- 고민을 적으면 답변이 스트리밍으로 들어온다
- 말투 선택: **직설** / **더 세게**
- 이미지 첨부 (버튼, 붙여넣기, 드래그 앤 드롭) — 캡처나 사진을 읽고 함께 답한다
- 대화는 `sessionStorage`에만 남는다. 서버에 저장하지 않는다

## API 키

`ANTHROPIC_API_KEY`는 브라우저로 내려가지 않는다. `netlify/functions/counsel.ts`에서만 읽는다.
Vite의 `VITE_` 접두 변수는 번들에 포함되므로 키에 쓰면 안 된다.

```bash
cp .env.example .env
# .env 에 ANTHROPIC_API_KEY 값을 채운다
```

## 실행

```bash
npm install
npm run dev
```

`@netlify/vite-plugin` 덕분에 `netlify dev` 없이 `npm run dev`만으로 함수가 함께 뜬다.

## 빌드

```bash
npm run build
```

## 배포

Netlify에 배포할 때는 사이트 환경 변수에도 `ANTHROPIC_API_KEY`를 넣는다.

## 구조

| 경로 | 역할 |
|---|---|
| `src/components/CounselChat.tsx` | 채팅 화면, 이미지 첨부 |
| `src/lib/counsel.ts` | `/api/counsel` SSE 스트림 파싱 |
| `src/lib/image.ts` | 첨부 이미지 리사이즈 및 base64 변환 |
| `netlify/functions/counsel.ts` | Claude 호출, 시스템 프롬프트, 스트리밍 |
