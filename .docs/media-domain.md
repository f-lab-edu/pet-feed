# 미디어 업로드와 게시글 첨부

작성일: 2026-11-05 (Asia/Seoul)

## 경계와 저장

- media-service(8086)는 `media_files` 메타데이터와 로컬 파일을 소유한다. 다른 서비스 엔티티나 저장소는 공유하지 않는다.
- 메타데이터: 서버 발급 UUID, 업로더 회원 키, 검증된 MIME, 바이트 수, 생성 시각(Instant).
- 파일명은 UUID만 사용한다. 사용자 파일명과 경로를 파일 시스템 경로로 사용하지 않는다.
- 기본 파일 경로는 media-service 실행 디렉터리의 `media-storage`이며 `MEDIA_STORAGE_PATH`로 변경한다. 물리 디스크 또는 OS에 마운트한 NAS 경로를 지정할 수 있다. S3 등 클라우드 구현은 아직 추가하지 않았다.
- 기존 `common-infrastructure` 모듈의 `com.petfeed.infrastructure.storage.ObjectStorage`에 범용 저장·조회·삭제·작업용 다운로드 계약을 정의한다. 같은 모듈의 `storage.local.LocalObjectStorage`가 기존 파일 저장을 구현한다. `MediaService`와 `VideoWorker`는 공통 인터페이스만 주입받고, 미디어 서비스의 `config.StorageConfiguration`에서 구현체와 저장 경로를 선택한다. 공통 구현은 미디어 도메인·설정·컴포넌트 스캔에 의존하지 않는다. 이후 클라우드 구현은 공통 인프라에 추가하고 빈 연결을 바꾸면 된다. AWS SDK 및 클라우드 구현은 현재 포함하지 않는다.
- 영상 작업자는 `MEDIA_VIDEO_WORK_PATH`(기본 `./media-work`) 아래 임시 디렉터리로 원본을 받아 변환하고, 영상·썸네일을 저장소에 올린 후 `READY`로 변경한다. 정상 종료 또는 처리 실패 시 임시 파일을 정리한다. 강제 종료로 남은 임시 파일 정리는 별도 과제다.
- post-service의 `post_media(post_id, display_order, media_id)`는 게시글과 첨부 ID·순서만 저장한다. 미디어 DB 외래 키는 없다.

## 외부 API

1. `POST /api/v1/media`: JWT 필요. Content-Type에 `image/jpeg`, `image/png`, `video/mp4` 중 하나를 지정하고 파일 바이트를 그대로 전송한다. multipart가 아니다. 성공 201, 응답은 `{mediaId, contentType, size, status, error}`다. 사진은 `READY`, 새 영상은 `PENDING`으로 시작한다. 업로드 성공은 영상 가공 완료를 뜻하지 않는다.
2. `POST /api/v1/posts`, `PUT /api/v1/posts/{id}`: 기존 본문에 `mediaIds` 배열을 추가한다. 최대 6개이며 중복·잘못된 UUID는 거부한다. Facade는 미디어 서비스에 업로드 존재와 작성자 소유 여부를 확인한 뒤 저장을 전달한다.
3. 상세 응답의 `mediaIds`는 저장 순서를 유지한다. 수정 요청에서 필드 생략/null이면 기존 첨부 유지, 빈 배열이면 모두 제거, 값이 있으면 전체 교체다. 본문은 기존처럼 필수다.
4. `GET /api/v1/posts/{postId}/media/{mediaId}`: JWT 필요. Facade가 게시글이 조회 가능하고 해당 ID가 첨부되어 있는지 확인한 뒤 파일을 반환한다. 삭제된 게시글이나 첨부에서 제거된 ID는 404다. Range 요청과 206 응답을 전달한다.

5. `GET /api/v1/media/{mediaId}`: JWT 필요. 업로더만 처리 상태를 조회할 수 있으며 다른 회원은 403이다. `PENDING`, `PROCESSING`, `READY`, `FAILED` 중 하나를 반환한다. `size`는 완료 후 변환된 파일 크기다.
6. `GET /api/v1/posts/{postId}/media/{mediaId}/thumbnail`: 조회 가능한 게시글에 연결된 영상의 JPEG 썸네일을 반환한다. 기존 영상이나 사진처럼 생성된 썸네일이 없으면 404다.

미디어 내부 API는 `/internal/v1/media`, `/validate`, `/{id}`, `/{id}/content`, `/{id}/thumbnail`다. 기존 서비스와 마찬가지로 내부 네트워크의 인증/접근 통제는 별도 과제이며 공개 배포 시 직접 노출하면 안 된다.

## 검증과 실패

- JPEG·PNG: 10MiB 이하, 실제 이미지 형식과 선언 MIME 일치, 이미지 디코딩 가능 여부 및 4천만 픽셀 제한을 검사한다.
- MP4: 업로드 시 50MiB 이하, ftyp 브랜드 및 최상위 박스 길이, moov/mdat 존재를 확인한다. 이후 Kafka 작업자가 FFmpeg로 H.264/AAC MP4 변환과 JPEG 썸네일 생성을 수행한다. 완료 전 또는 실패한 영상은 첨부 검증과 콘텐츠 조회에서 409를 반환한다.
- 빈 파일·미지원/위장 형식은 415, 크기 초과는 413, 다른 회원의 미디어 연결은 403이다.
- 업로드의 파일 저장/DB 저장 실패 시 생성한 파일을 정리한다. 프로세스가 그 사이 강제 종료되는 경우의 고아 파일 정리는 별도 과제다.
- 원본은 유지하고 변환 파일은 `{UUID}-{시도번호}.mp4`, 썸네일은 같은 이름의 `.jpg`로 저장한다. 연결 해제/게시글 소프트 삭제로 즉시 지우지 않는다. 작성 취소·미연결 파일·강제 종료로 남은 중간 산출물의 만료 정리와 영구 삭제 정책은 아직 없다.
- H2 파일 DB와 Flyway 마이그레이션으로 메타데이터를 보존한다. 같은 DB 경로와 미디어 저장 경로를 유지해야 재시작 후 조회할 수 있다. 설정과 이관 제한은 [로컬 DB 영속화](database-persistence.md)를 따른다.

## 화면과 성능

- API 모드에서 파일 선택, 사진/영상 미리보기, 제거, 업로드 진행 상태, 실패 재시도를 지원한다. 영상은 2초 간격으로 최대 3분간 처리 상태를 확인한 뒤 완료된 첨부로 게시글을 저장한다. 대기 시간 초과·상태 조회 실패는 ID를 유지하므로 다시 저장하면 상태 확인을 이어간다. 처리 실패는 다시 저장할 때 원본을 재업로드한다.
- 피드는 화면에 들어온 첨부를 인증 fetch로 자동 조회해 파일 전체(새 영상은 변환본)를 Blob URL로 표시한다. 영상이 60% 이상 보이면 한 개만 음소거·반복 재생하며, 화면 밖 또는 숨겨진 탭에서는 정지한다. 로딩 실패와 자동 재생 차단 시 수동 버튼/재생 컨트롤을 사용할 수 있다. 갱신/편집창 종료 시 URL을 해제한다. 큰 영상의 점진적 스트리밍과 CDN/서명 URL은 후속 작업이다.
- Gateway와 Facade는 현재 byte[]로 파일을 중계한다. 50MiB 제한은 요청당 제한이며, 동시 업로드의 메모리·대역폭 제한 및 사용자 저장량 제한은 후속 작업이다.
- 이미 내려받은 파일이나 삭제 직전에 시작된 조회까지 회수하지는 않는다. 신규 파일 조회에는 게시글 상태 검사를 적용하며 응답은 no-store다.

## 검증 실행

### Kafka 영상 처리 실행 (2026-12-03)

```powershell
docker compose -f compose.kafka.yml up -d
# libx264와 AAC 인코더를 포함한 FFmpeg 설치 경로. PATH에 있으면 생략 가능.
$env:FFMPEG_PATH = 'C:\tools\ffmpeg\bin\ffmpeg.exe'
.\gradlew.bat :media-service:bootRun
```

- Compose는 KRaft 브로커/컨트롤러 3개를 실행한다. 호스트 앱 주소는 `localhost:19092,localhost:29092,localhost:39092`이며 컨테이너 내부 주소는 `kafka-1:9092,kafka-2:9092,kafka-3:9092`다. `KAFKA_BOOTSTRAP_SERVERS`로 앱 주소를 바꾼다. 같은 PC 위의 개발용 클러스터이므로 PC 자체의 장애까지 분리하지는 않는다.
- 영상 토픽과 DLT는 파티션 3개, 복제 계수 3, `min.insync.replicas=2`를 사용하며 발행기는 `acks=all`이다. 앱 설정은 `KAFKA_REPLICATION_FACTOR`와 `KAFKA_MIN_INSYNC_REPLICAS`로 조절한다. 토픽은 `media.video-uploaded.v1`, 소비자 그룹은 `media-video-worker-v1`이다.
- 기존 단일 브로커의 `kafka-data` 볼륨을 재사용하거나 삭제하지 않는다. 새 클러스터는 별도 볼륨 3개를 사용한다. 기존 메시지·소비자 오프셋은 자동 이관되지 않으며, 기존 클러스터를 확장하는 경우에는 토픽 복제본 재배치도 별도로 수행해야 한다.
- 미디어 메타데이터와 Outbox 행을 같은 DB 트랜잭션으로 저장한다. 발행기는 2초마다 미발행 이벤트를 읽고 브로커 확인 후 삭제한다. Kafka가 중단되면 이벤트는 DB에 남고 발행을 재시도한다. 영상 바이트 대신 `eventId`, `mediaId`, `occurredAt`, `schemaVersion`만 전송한다.
- 작업자는 media-service 안의 Kafka 리스너다. 원본·산출물을 같은 저장 경로에서 읽고 쓴다. 여러 인스턴스로 확장하려면 공유 DB와 공유 파일 저장소가 필요하다. 현재 H2/로컬 파일 구성은 단일 인스턴스 실행용이다.
- 작업 시작 시 DB에 처리 상태·시도 횟수·임대 만료를 기록한다. 변환과 썸네일 생성 각각 기본 120초 제한이며 `VIDEO_TIMEOUT_SECONDS`로 1~600초 범위에서 조절한다. 실패는 최대 3회 시도 후 `FAILED`가 된다. 중복 완료 이벤트는 무시하고, 강제 종료 후 재전달은 만료된 임대를 회수한다. DB 장애는 Kafka 오프셋을 확정하지 않고 재시도한다.
- 잘못된 JSON·지원하지 않는 이벤트 버전은 `media.video-uploaded.v1.DLT`로 격리한다. DLT 발행 실패 시에도 오프셋을 확정하지 않는다. 운영에서는 DLT·Outbox 적체·소비자 지연을 모니터링하고 원인 수정 후 재처리해야 한다.
- `MEDIA_VIDEO_KAFKA_ENABLED=false`는 테스트/로컬에서 Kafka 연결만 끈다. 영상 업로드는 계속 대기 상태로 저장되며 완료되지 않는다. 사진에는 영향이 없다.
- V2 마이그레이션은 기존 파일을 `READY`로 유지한다. 기존 영상은 원본으로 제공하고 자동 재가공하지 않는다.
- 썸네일은 API로 제공하며 현재 피드 화면에는 자동 표시하지 않는다. 처리 완료/실패는 상태 API에서 확인하며 별도의 알림 이벤트는 발행하지 않는다.

### 테스트

```powershell
.\gradlew.bat :media-service:test :post-service:test :comment-service:test :facade:test :api-gateway:test --console=plain
node --check apps/api-gateway/src/main/resources/static/ui/app.js
# PowerShell에서는 cmd의 바이너리 stdin 리다이렉션 사용
cmd /c "node scripts/media-smoke.mjs < C:\fixtures\sample.mp4"
```

마지막 명령은 로컬 7개 서비스, Kafka, FFmpeg 실행 환경에서 테스트 계정과 첨부를 만들고 영상 완료·썸네일·Range·삭제 후 접근 차단을 확인한다. 업로드 테스트 파일은 현재 보존 정책에 따라 디스크에 남는다.

`media-service:test`에는 Embedded Kafka를 통한 이벤트 전달·DLT 격리, Outbox 실패 롤백/재시도, 중복 처리, 임대 복구, 실패 상한, DB 재시작 보존 테스트가 포함된다. 실제 FFmpeg 변환·재디코딩 테스트는 `FFMPEG_PATH` 환경 변수가 있을 때 실행한다. 기본 Kafka 통합 테스트는 변환기를 대체하므로 실제 코덱 처리를 검증하지 않는다.

설계 참고: [Spring Kafka 오류 처리](https://docs.spring.io/spring-kafka/reference/3.3/kafka/annotation-error-handling.html), [FFmpeg 프로토콜 제한](https://ffmpeg.org/ffmpeg-protocols.html).

참고: [Spring MVC Range 지원](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-range.html), [MDN 미디어 컨테이너와 코덱](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers). 실제 HTTP 검증용 공개 MP4는 [MDN CC0 예제](https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4)를 사용했다.
