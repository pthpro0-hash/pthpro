# mail-sender-local

내 PC에서만 실행하는 SMTP 기반 메일 발송 웹앱입니다.

## 기능

- 수신자 입력: 텍스트 붙여넣기 + CSV 업로드
- CSV 규칙: `email` 필수, `name` 선택
- 중복 이메일 제거
- 동일 제목/본문을 최대 500명에게 개별 발송
- 공통 첨부파일 최대 3개
- 미리보기 스냅샷 생성 후 최종 발송
- 발송 진행률 폴링 (`n / total`)
- 각 이메일별 성공/실패 결과 표시
- 첨부파일 라이브러리 보관 + 재사용 선택

## 실행

```bash
npm install
cp .env.example .env
npm start
```

브라우저에서 `http://localhost:3000` 접속.

## 테스트

```bash
npm test
```
