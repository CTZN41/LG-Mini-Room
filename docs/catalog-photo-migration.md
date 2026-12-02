# 제품 사진을 서울 S3로 옮기기

## 2026-12-02 운영 사진과 BGM

서울 운영 DB의 제품 3,249개가 사진 2,554장을 사용한다. 모니터 반영 후 추가된 100장을 업로드했다. 서버 전용 IAM 사용자 `lg-miniroom-catalog-photo-reader`로 실제 객체 2,554장의 크기·MIME·SHA-256을 검증하고 DB에 버킷을 기록했다. 미참조 사진 9장과 원본 열은 DB에 남아 있다. 변경 전 운영 백업은 `/home/ubuntu/miniroom-catalog-backups/20261201-235334`에 있다.

운영 서비스는 root 소유 파일 `/etc/lg-miniroom/media-s3.env`에서 자격을 전달받는다. 키 교체 시 새 키로 사진 API를 조회한 다음 기존 키를 폐기한다. 시연 종료 후에도 운영을 계속할지 확인하고, 종료하면 이 사용자의 키를 폐기한다. 제품 사진 두 조회 방식의 응답 헤더 `X-Miniroom-Photo-Source`에서 `s3` 또는 `sqlite`를 확인할 수 있다. 촬영 결과와 등록 가전 상세는 실제 사진을 불러오면 도트 썸네일을 사진으로 교체한다.

앱에서 사용 중인 원곡 4개의 같은 음표와 음색을 MP3로 내보냈다. 파일 목록과 체크섬은 [BGM 목록](../data/bgm-tracks.json)에 있다. 운영자 자격과 버킷 환경 변수를 설정한 뒤 FFmpeg를 PATH 또는 `FFMPEG`에 지정하고 `node scripts/publish-bgm.mjs`를 실행하면 된다. 같은 파일은 덮어쓰지 않고 S3에서 다시 받아 디코딩한다. 서버 키의 읽기 범위는 `catalog/photos/*`이며 BGM 재생은 기존 브라우저 합성 방식을 사용한다.

## 2026-11-30 중단 지점 — Phase 1 완료, 운영 전환 보류

| 단계 | 실제 진행 상태 |
| --- | --- |
| 0. 백업 | 서울 Lightsail의 운영 제품 DB를 백업했다. 운영 DB 파일 해시가 기준 시점과 같은 것을 다시 확인했다. 백업 위치와 검수 목록은 아래에 있다. |
| 1. S3 복사 | LG Mini Room 계정의 서울 버킷 `lg-miniroom-product-photos-617303712010-seoul`에서 퍼블릭 액세스 차단 4개 설정을 확인했다. `catalog/photos/`에 **2,454장, 135,970,008바이트**가 업로드됐다. 사진별 크기·MIME·SHA-256을 다시 검증했고 버킷의 객체 키와 크기 목록이 백업 명세와 일치했다. 미참조 9장은 원본 백업에 보존했다. |
| 2. 운영 사진 API | 로컬 테스트까지 진행했다. 운영 서버는 계속 SQLite에서 사진을 제공한다. 서버 전용 IAM 사용자·액세스 키 발급과 운영 설정 변경은 보류했다. |
| 3. 새 제품 가져오기 | 모니터 101종 가져오기와 실패 후 재실행은 로컬 모의 S3로 검증했다. 운영 DB에는 아직 적용하지 않았다. |
| 4. 경량 DB 전환 | 로컬 사본으로 시험했다. 실폰 검수와 운영 DB 교체는 남아 있다. |

사용자 요청으로 여기서 멈췄다. 다시 시작하면 **운영 서버가 사진을 읽을 권한을 어떤 방식으로 받을지**부터 정한다. 그 전에 카탈로그가 바뀌었다면 새 참조 사진을 대조하고 추가분만 복사한다.

## 2026-11-30 운영 기준

서울 Lightsail의 `/opt/lg-miniroom/data/lg_appliances.db`에서 제품 3,148행, 사진 2,463장, 제품이 사용하는 사진 2,454장을 확인했다. 미참조 9장도 백업에 들어 있다. 모니터 PR은 GitHub에 병합됐고 이 기준 DB에는 아직 반영되지 않았다. 사진 주소의 `id`는 제품 ID다. 같은 사진을 쓰는 여러 제품은 S3 객체 하나를 공유한다.

- 서버 백업은 `/home/ubuntu/miniroom-catalog-backups/20261130-112745`에 있다. 같은 폴더 이름으로 개발 PC의 `Documents/Codex/miniroom-catalog-backups`에도 복사했다.
- `lg_appliances.db` 백업 파일 SHA-256은 `3e9c847aa8c7d29e77ec6b7bae505ec507ba72c2ef1eae51f93f2740ca324715`이다. `manifest.json`에는 모든 제품 ID, 이미지 ID, SHA-256과 이미지별 크기·MIME·참조 여부가 있다.

## 사진 복사와 검증

아래 명령은 프로젝트 루트의 PowerShell 기준이다. Python 3.11 이상에서 이전 스크립트를 실행한다. 로그인에는 LG Mini Room 프로젝트 계정을 선택한다. 실행 전 `aws sts get-caller-identity --profile lg-miniroom`의 Account 값을 확인한다.

```powershell
python -m pip install "boto3[crt]>=1.42,<2"
$env:AWS_PROFILE = 'lg-miniroom'
$env:MINIROOM_PHOTO_BUCKET = 'lg-miniroom-product-photos-617303712010-seoul'
$backup = "$env:USERPROFILE/Documents/Codex/miniroom-catalog-backups/20261130-112745/lg_appliances.db"
python scripts/create-photo-bucket.py 617303712010
python scripts/catalog-photos.py upload "$backup"
python scripts/catalog-photos.py verify "$backup"
```

각 명령이 성공한 뒤 다음 명령을 실행한다. 사용 사진 수가 2,454장인지 비교한다. 업로드는 `catalog/photos/<sha256>` 키를 쓰고 기존 객체의 크기, MIME, 체크섬을 검증한다. 체크섬 헤더가 없으면 본문을 읽어서 검증한다. 내용이 예상과 다르면 중단한다. 중단 후 같은 명령을 다시 실행하면 이미 검증된 사진을 건너뛴다. 운영 카탈로그가 기준일 이후 바뀌었다면 새 폴더로 `backup`부터 다시 실행한다.

## API 전환과 새 제품

1. 배포한 서버에 `npm ci --omit=dev`로 의존성을 설치한다. 서비스 계정에는 지정한 버킷의 `catalog/photos/*`에 대한 `s3:GetObject` 권한을 제공한다. 버킷 생성·업로드는 운영자 자격으로 수행한다. 사진 API와 브라우저는 기존 주소를 쓴다.
2. 운영 DB를 대상으로 업로드·검증을 마친 뒤 같은 버킷 환경 변수로 `python scripts/catalog-photos.py bind data/lg_appliances.db`를 실행한다. 이때 사진과 제품 ID는 유지되고 DB에 버킷 이름이 기록된다. 가져오기 작업에서 버킷 설정이 빠지거나 다르면 쓰기를 중단한다.
3. systemd 서비스에 `MINIROOM_PHOTO_BUCKET`과 서버용 AWS 자격 공급자를 설정하고 재시작한다. 전체 DB를 쓰는 동안 S3 오류나 원본 불일치가 발생하면 SQLite에서 사진을 제공한다. 운영자가 브라우저로 로그인한 세션은 장기간 실행할 서버의 자격 공급자로 쓰지 않는다.
4. 모니터는 동일한 버킷 설정으로 `python scripts/import-monitors.py monitors.db data/lg_appliances.db`를 실행한다. 101종이 사진 100장을 공유한다. 사진 업로드가 끝난 뒤 제품 변경을 한 번에 저장한다. 중단된 업로드에서 이미 올라간 객체는 재실행 시 재사용한다. 에어컨·AI 홈의 검수본 가져오기와 사진 교체 스크립트도 같은 버킷 설정을 사용한다.

## 마지막 전환과 복구

아이폰 Safari와 갤럭시 Chrome에서 같은 제품을 열어 인벤토리·카메라 결과·기존 배치를 확인한다. 같은 기기와 망에서 사진 표시 시간을 바꾸기 전후로 기록한다.

검수 후 최신 전체 운영 DB의 쓰기 작업을 멈추고 최종 백업을 만든다. `python scripts/catalog-photos.py slim data/lg_appliances.db data/lg_appliances.slim.db`로 새 파일을 만든다. 이 명령은 전체 사용 사진을 다시 검증한 뒤 사진 원본 열만 제거하고 DB를 압축한다. 새 파일이 완성되면 서비스의 `MINIROOM_CATALOG_DB`를 그 경로로 바꿔 재시작한다. **전환 검수가 끝날 때까지 카탈로그 가져오기를 멈춰 두어야 이전 DB로 즉시 복귀할 수 있다.** 회원 DB는 별도 파일을 계속 쓴다.

복구할 때는 서비스의 카탈로그 경로를 마지막 전체 DB로 되돌리고 `MINIROOM_PHOTO_BUCKET`을 서비스에서 해제한 뒤 재시작한다. 경량 DB 운영 중 새 제품이 들어왔다면 해당 가져오기 기록까지 전체 DB에 반영해 ID와 수량을 맞춘 뒤 복귀한다.

## 로컬 재검증

```powershell
python -m pip install "boto3[crt]>=1.42,<2" "moto[s3]>=5,<6"
python tests/catalog-photo-migration.py data/lg_appliances.db monitors.db
node tests/catalog-photo-api.cjs
```

첫 검사는 모니터 반영 전 전체 DB와 검수된 모니터 스냅샷을 사용한다. 두 번째 검사는 로컬 HTTP 서버와 실제 AWS SDK로 S3 정상·장애·손상 응답을 재현한다.
