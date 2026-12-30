# 새벽작

AI 3명과 끝없이 두는 4인 리치마작 웹앱 (휴대폰 홈 화면에 설치해서 사용).

## 들어간 것
- 작혼 단위전 규칙: 반장전/동풍전, 적도라 3장, 25,000점 시작·1위 30,000점 이상이어야 종료, 우마 +15/+5/−5/−15
- 상대 실력 4단계 (자리마다 따로)
  - 입문: kobalab AI 옛 버전 0004 (패 효율만, 울기·오리기 없음)
  - 초보: kobalab AI 최신 버전
  - 중급: MIAI + 실수(많음 30% / 보통 18% / 적음 9% 확률로 차선수)
  - 고수: MIAI 그대로
- 중급·고수 성향 (MIAI 봇 A 공격 / B 밸런스 / C 수비)과 버릇 (울기·리치·다마·고타점, 강도 약·중·강)
- 모든 항목에 랜덤(🎲). 랜덤으로 정해진 항목은 대국 중 가려 두고 끝나면 공개 (메뉴에서 바로 보기 가능)
- 무한 대국, 자동 저장과 이어하기 (MIAI 자리 포함)
- 상대 손패 뒷면 표시 (작공방 세로 화면 배치)
- 세로·가로 화면, 치·퐁·깡·리치·론·쯔모·구종구패, 화료/유국/최종 결과 창
- 설정: 패 모서리 숫자 표시, 자동 화료, 울기 안 함, 한 번 탭으로 버리기, 빠른 진행, 효과음,
  샹텐 수, 쯔모기리 표시, 대기패 점수 미리보기, 💡 추천(연습), ⚠ 위험패 표시(연습)
- 조작: 두 번 탭 / 한 번 탭 / 위로 끌어 버리기 / 옆으로 밀어 고르기 / 누르면 돋보기 / 키보드 ← → Enter
- 화면: 도라·적도라 반짝임, 오야 배지, 울어 온 패 강조, 같은 패 색 표시, 화료 직후 "누가 쏘였는지" 배너,
  리치 대기·남은 장수·후리텐 패널
- 랭크전: 초심~작성 각 1·2·3 + 혼천(16단계). 포인트 표는 작혼 4인 단위전과 같다: (점수−25,000)/1,000 올림 + 순위 점수.
  단계별 상대 자동 배정, 승단 연출, 추천·위험패 잠금. 숫자는 `src/rank.ts` 한 곳에.
- 프로필: 단위·포인트·시작 단위 고르기, 순위/국 단위 성적, AI(MIAI) 일치율로 본 실력, 기풍진단, 업적 30개,
  "내가 해낸 화료", 최근 대국과 복기
- 채점 모델: 프로필에서 회피형(C, 기본)·밸런스형(B)·공격형(A) 중 고른다. 일치율·악수율, 추천, 실수 TOP 3, 실수 노트가 같은 모델을 쓰고 기록은 모델별로 쌓인다. 등급표는 회피형일 때만.
- 일치율·악수율: 일치율 = (내 수 확률 ÷ 1순위 확률)의 평균, 악수 = 확률 1% 미만인 수.
  작혼 등급표(작호1~혼천 상위권)로 수준을 어림하고, 타패·리치·후로별 집계와 약점을 프로필에 보여 준다.
  모델·버전이 다른 기록은 합치지 않는다(전적마다 기준 이름 저장). 예전 기록은 최근 대국에서 버튼으로 다시 채점.
  규칙·표는 `src/engine/eval.ts` 한 곳에. 점검: `node scripts/check-eval.ts`, `node scripts/check-reeval.ts`
- 복기: 끝난 대국을 MIAI 공격·밸런스·수비로 다시 분석해 한 수씩 비교 (최근 60판 기록 보관)
- 추천·위험패를 켠 대국은 연습 대국으로 따로 표시하고 성적·업적에서 뺀다
- Mortal 복기: 대국을 tenhou.net/6 JSON으로 바꿔 복사하고 mjai.ekyu.moe를 연다(사이트의 로봇 확인 때문에
  붙여넣기·제출은 직접). Mortal은 반장전만, 동풍전은 akochan. 변환 점검: `node scripts/check-tenhou6.ts`
- 백업·복원: 이 기기의 새벽작 데이터 전부를 JSON 파일 하나로 내보내고 들여오기(MIAI 모델은 제외)
- 실수 노트·나니키루: 복기에서 MIAI와 크게 다르게 버린 장면을 모아 "무엇을 버릴까" 문제로 다시 풀기
- 프로필 초기화

## MIAI 동작 방식
- 처음 중급·고수와 둘 때 모델(51MB)을 한 번 내려받아 기기에 저장한다.
- 워커 하나에 모델을 한 번만 올리고 AI 자리마다 세션을 연다.
- WebGPU가 되면 신경망 계산은 GPU, 안 되면 WebAssembly(CPU). 주소 끝에 `?cpu` 를 붙이면 CPU로 강제.
- 측정(이 PC): GPU 한 수 평균 약 0.09초, CPU 약 0.6초. GPU와 CPU 결과 확률 일치 확인.
- MIAI가 실패하거나 둘 수 없는 수를 내면 그 자리에 같이 돌고 있는 kobalab AI가 대신 둔다.
  상대 자리는 8초 안에 답이 없어도 그 수를 kobalab AI가 두고, 멈춘 엔진은 스스로 다시 켠다. 그동안 그 상대 이름 옆에 "MIAI 끊김"이 보인다.
  끊긴 기록은 `saebyeokjak.miaiLog`에 남아 백업 파일에 함께 들어간다.

## 배포 (GitHub Pages)
- `main` 브랜치에 올리면 `.github/workflows/deploy.yml` 이 빌드해서 GitHub Pages 에 자동 게시한다.
- 저장소 Settings → Pages → Source 를 "GitHub Actions" 로 한 번 설정해야 한다.
- 사이트는 `noindex` + robots.txt 로 검색에서 빠진다. (`public/_headers` 는 Netlify 용이라 Pages 에서는 쓰이지 않는다.)

## 실행
```
npm install
npm run dev      # 개발 서버 (http://localhost:5173)
npm run build    # 배포용 파일 → dist/
npm run sim      # kobalab AI 4명 한 판 + 이어하기 10회 검증
node scripts/sim-miai.ts expert   # MIAI 고수 3명 동풍전 + 이어하기 검증 (CPU라 15분쯤)
node scripts/sim-miai.ts mixed    # 입문·중급(울기)·고수(다마) 섞어서
```

## 구조
- `src/engine/rules.ts`: 규칙, 역 이름 한글화
- `src/engine/human.ts`: 내 자리 (선택지 계산 → 화면 응답 대기)
- `src/engine/session.ts`: 대국 진행, 상대 생성, 패산·응답 기록, 저장/이어하기, 전적
- `src/engine/legacy/`: kobalab AI 0004 (입문)
- `src/ai/miai-core.ts`: Mikiri WebAssembly 래퍼 (CPU / GPU)
- `src/ai/miai-player.ts`: kobalab 메시지 ↔ MJAI 변환, 실수·버릇 적용
- `src/ai/miai.worker.ts`, `src/ai/miai-host.ts`: 브라우저 워커와 모델 내려받기
- `src/ai/mikiri/`: Mikiri 웹 SDK의 WebGPU 백엔드 (MIT, 원본 그대로)
- `src/opponents.ts`, `src/ui/OpponentSetup.tsx`: 상대 설정·랜덤
- `public/miai/`: Mikiri 엔진(wasm), 셰이더, MIAI 모델, 라이선스
- `public/tiles/`: 패 그림 (FluffyStuff Riichi Mahjong Tiles, CC0)

## Mikiri 엔진 다시 빌드하기
Emscripten 필요. nanomena/mikiri 저장소의 `bindings/web/build_wasm.sh` 에서 `emcc` 를 `em++` 로 바꿔 실행
(최신 Emscripten은 C++ 링크에 em++ 이 필요). 결과 `dist/mikiri.mjs`, `mikiri.wasm`, `mikiri.json` 을 `public/miai/` 로.

## 라이선스 메모
- @kobalab/majiang-core, @kobalab/majiang-ai: MIT (Satoshi Kobayashi)
- Mikiri 엔진·웹 SDK: MIT (nanomena) — `public/miai/MIKIRI-LICENSE.txt`, `src/ai/mikiri/LICENSE`
- MIAI 모델 riichi-4p-2613: Miai Model License 1.0 — `public/miai/MODEL-LICENSE.txt`.
  홈 화면 아래에 "Miai Mahjong by nanomena" 와 https://riichi.miai.moe/ 표기. 수정하지 않은 원본 가중치.
- 패 그림: CC0
