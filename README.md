# telegram-deploy-bot

텔레그램이나 애플워치 단축어로 GitHub PR을 골라 머지하고, `main`을 `release` 브랜치에 합쳐 배포를 시작하는 봇이에요. Vercel 서버리스 함수로 돌아가요.

## 흐름

1. `/deploy`를 보내거나 단축어로 `/api/trigger`를 부르면 열린 PR 목록이 버튼으로 와요.
2. 버튼을 누르면 봇이 그 PR의 CI 상태를 확인하고, 통과했으면 PR을 머지해요.
3. PR이 `main` 대상이면 `main`을 `release`에 합쳐요. `release`의 GitHub Actions가 실제 배포를 해요.
4. 배포 워크플로우가 끝나면 GitHub Webhook(`/api/notify`)으로 결과 알림이 와요.

CI가 실패했거나 아직 돌고 있으면 머지하지 않아요. `main`이 아닌 브랜치 대상 PR은 머지만 하고 `release`에는 합치지 않아요.

## 엔드포인트

| 경로 | 용도 | 인증 |
| --- | --- | --- |
| `GET /api/telegram` | 상태 확인 | 없음 |
| `POST /api/telegram` | 텔레그램 Webhook | `X-Telegram-Bot-Api-Secret-Token` |
| `POST /api/notify` | GitHub `workflow_run` Webhook | `X-Hub-Signature-256` |
| `POST /api/trigger` | 텔레그램으로 PR 선택 메뉴 보내기 | `X-Trigger-Secret` 헤더 또는 body `secret` |
| `GET/POST /api/prs` | 열린 PR 목록 (`"번호 \| 라벨"` 배열) | `X-Trigger-Secret` 헤더 (예전 `?secret=`도 당분간 허용) |
| `POST /api/deploy` | `pr_number` 또는 `pr_label`로 PR 머지 + release 반영 | `X-Trigger-Secret` 헤더 또는 body `secret` |

`/api/prs`의 `?secret=` 방식은 URL이 로그에 남을 수 있어서 권장하지 않아요. 단축어에서 헤더로 바꾸면 좋아요.

## 환경 변수

| 이름 | 설명 |
| --- | --- |
| `TELEGRAM_TOKEN` | 텔레그램 봇 토큰 |
| `GITHUB_TOKEN` | PR 조회, 머지, CI 상태 읽기용 토큰 |
| `GITHUB_REPO` | 대상 저장소 (`owner/name`) |
| `ALLOWED_USER_ID` | 허용할 텔레그램 chat ID, 쉼표로 구분 |
| `TRIGGER_SECRET` | 단축어용 비밀값 |
| `WEBHOOK_SECRET` | GitHub Webhook 서명 비밀값 |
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
  config.js      환경 변수 읽기
  security.js    비밀값 비교, GitHub 서명, 텔레그램 secret_token
  github.js      GitHub API와 CI 상태 판단
  telegram.js    텔레그램 API와 Webhook secret 등록
  deploy-flow.js PR 머지 → main → release 흐름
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
