# telegram-deploy-bot

아이폰 단축어나 텔레그램으로 프론트·서버 저장소의 PR을 골라 `dev`, `release` 또는 둘 다에 배포를 시작하는 봇이에요. Vercel 서버리스 함수로 돌아가요.

## 흐름

1. 단축어나 `/deploy`로 **저장소**를 골라요: 프론트 또는 서버.
2. 그 저장소의 열린 **PR**을 골라요.
3. **배포 대상**을 골라요.

| 대상 | 하는 일 |
| --- | --- |
| `dev` | PR은 머지하지 않고 열어 둬요. PR의 최신 커밋을 `dev`에 합쳐 푸시해요. |
| `release` | PR을 머지하고, `main`을 `release`에 합쳐 푸시해요. |
| `both` (둘 다) | PR을 머지하고, `main`을 `dev`와 `release`에 차례로 합쳐 푸시해요. |

어느 경우든 PR의 CI가 실패했거나 아직 돌고 있으면 아무것도 머지하지 않아요. `release`나 둘 다를 골랐는데 PR이 `main`이 아닌 브랜치 대상이면 PR만 머지하고 `dev`/`release`에는 합치지 않아요. 실제 배포는 각 브랜치의 GitHub Actions가 하고, 끝나면 GitHub Webhook(`/api/notify`)으로 결과 알림이 와요 (`dev`, `release` 브랜치).

## 엔드포인트

| 경로 | 용도 | 인증 |
| --- | --- | --- |
| `GET /api/telegram` | 상태 확인 (저장소 접근 여부는 로그에만 남김) | 없음 |
| `POST /api/telegram` | 텔레그램 Webhook | `X-Telegram-Bot-Api-Secret-Token` |
| `POST /api/notify` | GitHub `workflow_run` Webhook | `X-Hub-Signature-256` |
| `POST /api/trigger` | 텔레그램으로 배포 메뉴 보내기. `target`이 있으면 PR 목록부터 | `X-Trigger-Secret` 헤더 또는 body `secret` |
| `GET/POST /api/prs` | `target` 저장소의 열린 PR 목록 (`"번호 \| 라벨"` 배열) | `X-Trigger-Secret` 헤더 (예전 `?secret=`도 당분간 허용) |
| `POST /api/deploy` | `target`, `mode`, `pr_number` 또는 `pr_label`로 배포 | `X-Trigger-Secret` 헤더 또는 body `secret` |

값은 body(JSON)나 query로 보내요.

- `target`: `frontend`(기본) 또는 `server`. `프론트`, `서버`도 돼요.
- `mode`: `dev`, `release`(기본), `both`. `데브`, `main`, `둘 다`도 돼요.

둘 다 비워 두면 예전처럼 프론트 PR을 머지하고 `main` → `release`를 해요.

## 단축어 예시

1. **메뉴에서 선택**: `프론트`, `서버` → 변수 `target`
2. **URL 콘텐츠 가져오기**: `POST /api/prs`, 헤더 `X-Trigger-Secret`, JSON `{"target": target}`
3. **목록에서 선택**: 2번 결과 → 변수 `pr`
4. **메뉴에서 선택**: `dev`, `release`, `둘 다` → 변수 `mode`
5. **URL 콘텐츠 가져오기**: `POST /api/deploy`, 헤더 `X-Trigger-Secret`, JSON `{"target": target, "mode": mode, "pr_label": pr}`
6. 결과의 `message`를 알림으로 보여 주기

`/api/prs` 결과가 `{"prs": [], ...}`이면 열린 PR이 없는 거예요.

## 환경 변수

| 이름 | 설명 |
| --- | --- |
| `TELEGRAM_TOKEN` | 텔레그램 봇 토큰 |
| `GITHUB_TOKEN` | PR 조회, 머지, CI 상태 읽기용 토큰 (프론트, 그리고 따로 없으면 서버도) |
| `GITHUB_REPO` | 프론트 저장소 (`owner/name`). `FRONTEND_REPO`가 있으면 그 값을 써요 |
| `SERVER_REPO` | (선택) 서버 저장소. 없으면 프론트 저장소 owner의 `emr-server-main`. 이름만 쓰면 프론트 owner를 붙여요 |
| `SERVER_GITHUB_TOKEN` | (선택) 서버 저장소용 토큰. 없으면 `GITHUB_TOKEN`을 써요 |
| `ALLOWED_USER_ID` | 허용할 텔레그램 chat ID, 쉼표로 구분 |
| `TRIGGER_SECRET` | 단축어용 비밀값 |
| `WEBHOOK_SECRET` | GitHub Webhook 서명 비밀값 (프론트·서버 저장소 Webhook에 같은 값) |
| `CI_LOG_URL` | (선택) 완료 메시지에 붙일 CI 로그 링크 |
| `TELEGRAM_WEBHOOK_SECRET` | (선택) 텔레그램 Webhook secret_token. 없으면 봇 토큰에서 만든 값을 써요 |
| `TELEGRAM_WEBHOOK_URL` | (선택) 웹훅이 비어 있을 때 등록할 주소. 없으면 Vercel 프로덕션 도메인의 `/api/telegram`을 써요 |

## 텔레그램 Webhook 비밀값

텔레그램이 보낸 요청만 받도록 `X-Telegram-Bot-Api-Secret-Token` 헤더를 확인해요. 봇은 `GET /api/telegram`(상태 확인)이 처음 불릴 때 텔레그램에 등록된 Webhook 주소는 그대로 두고 `secret_token`만 붙여 다시 등록해요. Webhook이 비어 있으면 프로덕션 배포에서만 프로덕션 도메인의 `/api/telegram`으로 새로 등록해요. 프리뷰 배포는 등록하지 않아요. 그래서 따로 설정할 건 없어요.

## 구조

```
api/          Vercel 함수 (엔드포인트마다 한 파일, 얇게 유지)
lib/
  handler.js     공통 뼈대: 요청 로그, 메서드 확인, 오류 처리
  clients.js     요청마다 설정과 GitHub/텔레그램 클라이언트 생성
  config.js      환경 변수 읽기, 프론트/서버 저장소 설정
  choices.js     저장소(target)와 배포 대상(mode) 값과 브랜치 이름
  security.js    비밀값 비교, GitHub 서명, 텔레그램 secret_token
  github.js      GitHub API와 CI 상태 판단
  telegram.js    텔레그램 API와 Webhook secret 등록
  deploy-flow.js dev / release / 둘 다 배포 흐름
  messages.js    사용자에게 보이는 문구와 버튼
  http.js        요청 원문 읽기
test/         node --test 테스트
```

## 개발

```bash
npm install
npm test
```

테스트는 Node 내장 테스트 러너(`node --test`)를 써요.
