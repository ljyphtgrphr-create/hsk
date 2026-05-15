# 词汇 · HSK (PWA) — v2

HSK 1급~高等 11,092개 단어 5지선다 학습 + 오답노트 + **학습 진도 추적**.

## v2의 변경점 (이전 버전과 비교)

1. **예문이 완전 오프라인** — Tatoeba API 직접 호출(CORS 막힘) 대신, 첫 실행 시 63,000개 예문 데이터셋을 GitHub에서 받아 IndexedDB에 색인. **프록시 워커 불필요**.
2. **3회 연속 정답 → 자동 숨김** — 익힌 단어는 더 이상 출제되지 않아요. 오답이 나오면 다시 풀에 복귀.
3. **진도 탭 추가** — 급수별 학습 완료율을 한눈에 (예: 1급 80%, 2급 45%).
4. **단어 카드에 streak 표시** — 점 3개 중 몇 개가 채워졌는지 보여줌.
5. **설정에서 숨김 모드 ON/OFF**, 숨김 일괄 해제, 진도 초기화 가능.

## 포함된 기능

- **5지선다 퀴즈** — 한자 → 영어 의미 선택 (선지도 CC-CEDICT 정의)
- **급수 필터** — 1~6급/高等 중 학습할 급수 선택
- **즉시 해설** — 정답·오답 직후 병음, CC-CEDICT 영어 정의, **예문 3개(한자·병음·영어)**, 양사, 번체 표시
- **오답노트 자동 누적** — 틀린 단어 자동 저장, 횟수 카운트, 가중치 출제
- **숨김 모드** — 3회 연속 정답이면 자동 숨김 (설정에서 OFF 가능)
- **진도 탭** — 급수별 익힌 단어 비율
- **완전 오프라인** — 첫 실행 시 사전+예문 약 10MB 다운로드 후 영구 오프라인
- **PWA 설치** (iOS Safari, Android Chrome, 데스크톱 Chrome)

## 첫 실행 시 다운로드

| 출처 | 용도 | 라이선스 |
|---|---|---|
| `raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary` | 사전 정의·병음 (~3MB) | MIT, 내부적으로 CC-CEDICT (CC BY-SA 4.0) |
| `raw.githubusercontent.com/krmanik/Chinese-Example-Sentences` | 예문 63,352개 (~7MB) | Tatoeba 출처, CC BY 2.0 FR |

GitHub raw는 CORS를 허용하므로 브라우저에서 직접 다운로드 가능. 한 번 받으면 IndexedDB에 저장되어 이후 영구 오프라인.

## 학습 진도 동작 방식

- 정답 → 그 단어의 `correctStreak` +1
- 오답 → `correctStreak` = 0, 오답노트에 추가
- `correctStreak` ≥ 3이면 자동으로 **숨김** 처리되어 출제 풀에서 제외
- 오답이 나오면 자동으로 숨김 해제 + streak 0으로 리셋
- 설정에서 숨김 모드를 OFF로 하면 모든 단어가 다시 출제됨

진도 탭에서 각 급수별로 "익힌 단어 / 총 단어" 비율을 막대그래프로 표시.

## 배포 방법

HTTPS 환경에서만 PWA 설치 가능 (localhost 제외).

### GitHub Pages
폴더를 레포 루트에 push → Settings → Pages → main branch / root.

### Cloudflare Pages / Netlify / Vercel
폴더 드래그앤드롭. 빌드 명령 없음.

### 로컬 테스트
```bash
cd hskpwa
python3 -m http.server 8000
```

## 홈 화면에 추가

- **iOS Safari**: 공유 → 홈 화면에 추가
- **Android Chrome**: 메뉴 → 앱 설치
- **데스크톱 Chrome / Edge**: 주소창 오른쪽 설치 아이콘

## 파일 구성

```
index.html             — 진입점
styles.css             — 스타일
app.js                 — 컨트롤러
storage.js             — IndexedDB (오답, 사전, 예문, 진도)
dict.js                — 정의/예문 로컬 조회
bootstrap.js           — 첫 실행 시 사전+예문 다운로드
sw.js                  — Service Worker
manifest.webmanifest   — PWA 매니페스트
words.json             — 단어 11,092개
icon-*.png             — 아이콘
```

## 데이터 저장 위치

모두 사용자 브라우저 로컬:
- 오답 단어 → IndexedDB `hskdb` / `wrong`
- 학습 진도 (streak, hidden) → IndexedDB `hskdb` / `progress`
- 사전 정의·병음 (~6MB) → IndexedDB `hskdb` / `dict`
- 예문 색인 (~7MB) → IndexedDB `hskdb` / `examples`
- 설정 → IndexedDB `hskdb` / `meta`
- 세션 통계 → localStorage `hsk.stats`

브라우저 데이터를 지우면 같이 사라집니다.

## 이전 버전(v1)에서 업그레이드 시

기존 IndexedDB는 자동 마이그레이션됩니다 (DB 버전 1 → 2). 단,
- 첫 실행 시 예문 데이터셋을 새로 받아야 해요 (~7MB)
- 기존 진도 정보는 없으므로 모든 단어가 다시 출제 풀에 들어감

깔끔히 시작하고 싶으면 브라우저 개발자도구 → Application → IndexedDB → `hskdb` 삭제.

## 출처

- 단어 목록: 사용자 제공 (HSK 1-9 词汇)
- 정의·병음: [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) (MIT) / [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) (CC BY-SA 4.0)
- 예문: [Chinese-Example-Sentences](https://github.com/krmanik/Chinese-Example-Sentences) by krmanik / 원본 [Tatoeba](https://tatoeba.org) (CC BY 2.0 FR)
