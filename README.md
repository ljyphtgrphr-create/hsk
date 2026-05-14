# 词汇 · HSK (PWA)

HSK 1급~高等 11,092개 단어를 5지선다로 학습하고, 틀린 단어를 자동으로 오답노트에 모아 반복 복습하는 개인용 PWA. TOEFL 버전과 같은 구조에 **급수별 필터**와 **병음·중영 사전**이 추가된 버전입니다.

## 포함된 기능

- **5지선다 퀴즈** — 한자 → 영어 의미 선택 (선지도 CC-CEDICT 사전 영어 정의)
- **급수 필터** — 1급/2급/3급/4급/5급/6급/高等 중 원하는 것만 선택해 학습
- **즉시 해설** — 정답·오답 직후 병음, CC-CEDICT 영어 정의, Tatoeba 중-영 예문(최대 3개), 양사, 번체 표시
- **오답노트 자동 누적** — 틀린 단어는 자동 저장되고 **틀린 횟수**가 카운트됨
- **오답만 복습 모드** — 오답노트에 있는 단어만 출제 (틀린 횟수가 많을수록 자주 나옴)
- **세션 통계** — 푼 문제 / 맞춘 횟수 / 오답 단어 수
- **오프라인 작동** — 첫 실행 시 사전 데이터 한 번 다운(약 6–8MB) 후 IndexedDB 캐싱. 이후 단어 학습은 완전 오프라인
- **홈 화면 설치 가능** (iOS Safari, Android Chrome, 데스크톱 Chrome)

## ⚠️ 의존성 (꼭 알아두세요)

이 앱은 외부 데이터에 의존하기 때문에 인터넷 연결과 외부 서비스 상태에 영향을 받습니다.

| 구분 | 출처 | 시점 | 실패 시 |
|---|---|---|---|
| 단어 목록 (11,092개) | 앱에 내장 | — | — |
| 사전 정의 + 병음 | `raw.githubusercontent.com` | 첫 실행 1회 | 앱 진입 불가, 재시도 안내 |
| 예문 (Tatoeba) | `tatoeba.elnu.com` (CORS 프록시) | 단어 풀 때마다 | 그 단어 예문만 비어 보임 |

### 사전 데이터 (필수)
첫 실행 시 [drkameleon/complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) 레포에서 `complete.min.json`(약 6MB)을 다운받습니다. MIT 라이선스로 CC-CEDICT 정의와 병음을 통합해둔 데이터. 한 번 받으면 IndexedDB에 저장되어 이후 영구 오프라인.

### 예문 (선택)
Tatoeba 공식 API는 CORS를 막아서 브라우저에서 직접 호출 불가. 기본값은 공개 미러 `tatoeba.elnu.com`. 이게 다운되면 예문만 안 나오고 학습 자체는 계속 가능. 더 안정적으로 가려면 본인 Cloudflare Worker를 띄우세요 (아래 가이드).

## 배포 방법

**HTTPS** 환경에서만 PWA 설치 가능 (localhost 제외).

### 옵션 1: GitHub Pages

```bash
# 1. 이 폴더 전체를 GitHub 레포 루트에 push
# 2. Settings → Pages → Source: main branch, /(root)
# 3. https://<username>.github.io/<repo>/ 접속
```

### 옵션 2: Cloudflare Pages / Netlify / Vercel
폴더를 드래그앤드롭하면 즉시 배포. 빌드 명령 없음.

### 옵션 3: 로컬 테스트
```bash
cd hskpwa
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

## 홈 화면에 추가
- **iOS Safari**: 공유 → "홈 화면에 추가"
- **Android Chrome**: 메뉴 (︙) → "앱 설치"
- **데스크톱 Chrome / Edge**: 주소창 오른쪽 설치 아이콘

## Tatoeba용 자체 Cloudflare Worker (선택, 5분)

기본 프록시(`tatoeba.elnu.com`)는 무료 공개 서비스라 사용량 제한이나 다운 가능성이 있어요. 안정적으로 가려면 자기 워커를 띄우세요:

1. <https://dash.cloudflare.com> 가입 (무료)
2. Workers & Pages → Create → "Start with Hello World!" → Get started
3. 이름 짓고 (예: `hsk-tatoeba-proxy`) → Deploy
4. "Edit code" 누른 뒤 기본 코드 다 지우고 아래 코드 붙여넣기 → Deploy

```js
export default {
  async fetch(req) {
    const url = new URL(req.url);
    const params = url.searchParams.toString();
    if (!params) return new Response("missing params", { status: 400 });

    const target = `https://tatoeba.org/eng/api_v0/search?${params}`;
    const resp = await fetch(target);
    const body = await resp.text();
    return new Response(body, {
      status: resp.status,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=86400"
      }
    });
  }
};
```

5. 배포된 URL 복사 (예: `https://hsk-tatoeba-proxy.your-name.workers.dev`)
6. 앱 → 설정 → "예문 출처 (Tatoeba 프록시)" 칸에 붙여넣고 저장

## 파일 구성

```
index.html             — 진입점
styles.css             — 스타일
app.js                 — 컨트롤러, 퀴즈 로직, 렌더링
storage.js             — IndexedDB 래퍼 (오답 + 사전 + 예문 캐시)
dict.js                — 사전 조회 / Tatoeba 예문 fetch
bootstrap.js           — 첫 실행 시 사전 다운로드
sw.js                  — Service Worker (오프라인용)
manifest.webmanifest   — PWA 매니페스트
words.json             — 단어 11,092개 (사용자 엑셀 가공)
icon-*.png             — 앱 아이콘
```

## 데이터 저장 위치

모든 데이터는 **사용자 브라우저 로컬에만** 저장.

- 오답 단어 + 틀린 횟수 → IndexedDB (`hskdb` / `wrong`)
- 사전 정의·병음 (약 6MB) → IndexedDB (`hskdb` / `dict`)
- 받은 적 있는 예문 → IndexedDB (`hskdb` / `examples`)
- 선택한 급수, 프록시 URL → IndexedDB (`hskdb` / `meta`)
- 세션 통계 → localStorage (`hsk.stats`)

브라우저 데이터를 지우면 같이 사라집니다 (재다운로드 필요).

## 출처

- 단어 목록: 사용자 제공 (HSK 1-9 词汇 엑셀)
- 정의 + 병음: [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) (MIT) — 내부적으로 [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) (CC BY-SA 4.0) 사용
- 예문: [Tatoeba](https://tatoeba.org) — CC BY 2.0 FR
- Tatoeba CORS 프록시: [tatoeba-api-node by ElnuDev](https://codeberg.org/ElnuDev/tatoeba-api)
