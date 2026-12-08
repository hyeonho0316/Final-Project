# 더미 데이터 (실제 수집값 아님) / DUMMY DATA, NOT REAL

이 폴더의 `SAMPLE_` 파일은 모두 **가짜 데이터**입니다. TAGO API로 수집한 값이 아닙니다.

- 만든 방법: `python tago/make_sample_data.py`
  - 게임에서 가정한 시간표(1001 약 26분, 1002 약 25분, 700 약 40분 간격)에 무작위 오차를 더해 만들었습니다.
  - `route_id`는 `SAMPLE-1001`처럼 지어낸 값입니다.
- 용도: API 키 없이 처리 코드(`tago/process_arrivals.py`)를 시험해 보기 위한 것입니다.
- 실제 수집 파일은 `data/tago/arrivals_YYYY-MM-DD.csv`, `data/tago/polls_YYYY-MM-DD.csv` 이름으로 생깁니다.
- API 키(`TAGO_KEY`)는 보안 때문에 저장소에 올리지 않습니다.

| 파일 | 내용 |
|---|---|
| `SAMPLE_arrivals_2026-12-09.csv` | 2.5분마다 받은 "몇 번 버스가 몇 초 뒤 도착" 예측 (실제 수집 파일과 같은 열) |
| `SAMPLE_polls_2026-12-09.csv` | API 호출 한 번당 한 줄, 오류 포함 |
| `SAMPLE_bus_passes.csv` | 처리 결과: 정류장을 지난 버스 한 대당 한 줄 |
| `SAMPLE_headways.csv` | 처리 결과: 노선·정류장별 배차 간격 평균, 표준편차, 최소, 최대 |
