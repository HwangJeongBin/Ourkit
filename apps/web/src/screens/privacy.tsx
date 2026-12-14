import {
  DELETED_RETENTION_DAYS,
  ERROR_REPORT_RETENTION_DAYS,
  EVENT_RETENTION_DAYS,
  FEEDBACK_RETENTION_DAYS,
  SESSION_TTL_DAYS,
} from "@ourkit/schema";
import { type ReactNode, useEffect } from "react";
import { OPERATOR_EMAIL, PRIVACY_EFFECTIVE_DATE } from "../lib/operator";
import { Link } from "../router";
import { Page, TopBar } from "../ui/page";
import { WHAT_HAPPENS } from "./account";

/**
 * 개인정보처리방침(4-6, Play 스토어 등록에 필요). 로그인 없이 /privacy 로 봅니다.
 * 계정 삭제 안내는 /privacy#delete (Play 의 '계정 삭제 URL').
 * 서버가 실제로 하는 일과 같게 유지합니다: 받는 항목·보관 기간이 바뀌면 이 화면과 시행일을 함께 고칩니다.
 */
export function PrivacyScreen() {
  // 처음 열 때 #delete 같은 위치로 이동(SPA 라 브라우저가 스스로 못 찾음)
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  const contact = OPERATOR_EMAIL ? (
    <>
      이메일 <a href={`mailto:${OPERATOR_EMAIL}`}>{OPERATOR_EMAIL}</a> 또는 앱의 '내 정보 &gt; 의견
      보내기'
    </>
  ) : (
    <>앱의 '내 정보 &gt; 의견 보내기'</>
  );

  return (
    <Page className="privacy">
      <TopBar back="/" title="개인정보처리방침" />
      <article className="space-y-8 text-[15px] leading-relaxed [&_a]:text-accent [&_a]:underline [&_li]:mt-1.5 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        <p className="text-muted">시행일 {PRIVACY_EFFECTIVE_DATE}</p>
        <p>
          Ourkit 은 친구·커플·가족이 작은 앱을 함께 만들어 쓰는 서비스예요. 꼭 필요한 정보만 받고,
          받은 정보는 아래에 적은 곳에만 써요. 받은 정보를 팔거나 광고에 쓰지 않아요.
        </p>

        <Section title="1. 받는 정보와 쓰는 곳">
          <ul>
            <li>
              <b>카카오 로그인</b>: 카카오 회원번호, 닉네임(필수), 프로필 사진(선택). 로그인과, 같은
              공간 멤버에게 이름·사진을 보여 주는 데 써요. 이메일·전화번호는 받지 않아요.
            </li>
            <li>
              <b>생년월일</b>(필수): 처음 로그인할 때 직접 넣어요. 가입할 수 있는 나이(만 14세
              이상)인지 확인하고, 나이에 맞는 기능을 보여 주는 데 써요. 다른 사람에게는 보여 주지
              않아요.
            </li>
            <li>
              <b>직접 만들고 남기는 것</b>: 공간 이름, 앱과 그 설정, 앱에 남긴 기록·사진, 직접 만든
              앱의 코드. 같은 공간 멤버와, 링크를 켠 앱이면 링크를 연 사람에게 보여 주는 데 써요.
            </li>
            <li>
              <b>스토어에 앱을 올릴 때</b>: 직접 만든 앱 코드의 사본(비밀 값은 빼고), 앱 이름·소개·
              이모지·분류, 만든 사람으로 보일 별명. 운영자가 확인한 뒤 스토어에 올려 누구나 보고
              가져가 쓸 수 있게 하는 데 써요. 승인하면 앱 첫 화면을 찍어 썸네일로 써요. 언제든 내릴
              수 있고, 탈퇴하면 모두 내려가요.
            </li>
            <li>
              <b>링크로 참여할 때</b>: 적은 닉네임(앱 설정에 따라 선택), 이 기기를 알아보는 참여
              정보(쿠키). 내가 남긴 답을 고치고 지울 수 있게 하는 데 써요.
            </li>
            <li>
              <b>알림</b>: 기기 알림 토큰(암호화해서 저장). 새 기록·새 멤버 알림을 보내는 데 쓰고,
              앱마다 끌 수 있어요.
            </li>
            <li>
              <b>직접 보낼 때만</b>: 의견·템플릿 요청 글, '오류 알리기'로 보낸 오류 내용과 앱 코드,
              공개 링크 신고 사유. 답하고, 고치고, 문제가 있는 링크를 닫는 데 써요.
            </li>
            <li>
              <b>쓰는 동안 생기는 것</b>: 로그인 유지 정보(쿠키·앱 토큰), 사용 기록(어느 화면을
              열었는지, 어떤 오류가 났는지, 웹·Android·iOS 중 무엇인지, 앱 버전). Ourkit 을 고치는
              데 써요. 사용 기록에는 남긴 글·사진·앱 코드·이름·IP 주소를 넣지 않고, '내 정보 &gt;
              사용 기록 보내지 않기'로 끌 수 있어요.
            </li>
            <li>
              IP 주소는 지나친 요청을 막는 데 쓰고 Ourkit 데이터베이스에는 저장하지 않아요. 운영
              서버 기록(Cloudflare)에는 접속 정보가 3일 동안 남을 수 있어요.
            </li>
          </ul>
        </Section>

        <Section title="2. 보관 기간">
          <ul>
            <li>계정 정보와 만든 것: 탈퇴하거나 직접 지울 때까지.</li>
            <li>
              지운 공간·앱·기록: 지우면 바로 보이지 않고, {DELETED_RETENTION_DAYS}일 뒤 완전히
              지워요.
            </li>
            <li>
              로그인 유지 정보: 로그인한 뒤 {SESSION_TTL_DAYS}일. 로그아웃하면 바로 쓸 수 없게 되고,
              기간이 끝나면 지워요.
            </li>
            <li>사용 기록: {EVENT_RETENTION_DAYS}일.</li>
            <li>오류 알리기: {ERROR_REPORT_RETENTION_DAYS}일.</li>
            <li>의견·템플릿 요청: {FEEDBACK_RETENTION_DAYS}일.</li>
            <li>
              스토어에 올린 앱: 내리거나 탈퇴할 때까지 스토어에 보여요. 이미 다른 공간에 가져간
              사본은 그 공간의 앱으로 남아요.
            </li>
            <li>
              법령이 따로 보관을 정한 경우에는 그 기간 동안 보관해요. 지금은 해당하는 것이 없어요.
            </li>
          </ul>
        </Section>

        <Section title="3. 다른 곳에 주는 정보">
          <p>
            받은 정보를 다른 회사에 팔거나 넘기지 않아요. 다만 서비스를 돌리기 위해 아래 회사의
            서버를 써서, 정보가 그 회사의 국외 서버에 보관되거나 지나가요. 회원 가입(로그인) 때 이
            내용에 동의한 것으로 보고, 동의하지 않으면 Ourkit 을 쓸 수 없어요.
          </p>
          <ul>
            <li>
              <b>Cloudflare, Inc.</b>(미국): 서비스 서버 운영, 사진 저장. 위 1번의 모든 정보가
              지나가요. 서버는 전 세계 데이터센터에 있어요. 보관 기간은 위 2번과 같아요.
            </li>
            <li>
              <b>Neon, Inc.</b>(미국): 데이터베이스. 위 1번의 정보(사진 제외)를 싱가포르
              데이터센터에 보관해요. 보관 기간은 위 2번과 같아요.
            </li>
            <li>
              <b>Google LLC</b>(미국, Firebase 클라우드 메시징): 알림 보내기. 기기 알림 토큰과 알림
              글이 보낼 때 지나가요.
            </li>
            <li>
              <b>Discord, Inc.</b>(미국): 운영자 알림. 의견·신고·오류 알리기 글과 스토어 신청(앱
              이름)이 운영자에게 전달될 때 지나가요.
            </li>
          </ul>
          <p className="mt-2">
            정보는 쓸 때마다 암호화된 연결(HTTPS)로 보내요. 이 회사들은 Ourkit 을 대신해 정보를 다룰
            뿐, 자기 목적으로 쓰지 않아요.
          </p>
        </Section>

        <Section title="4. 계정과 정보 지우기" id="delete">
          <p>
            Ourkit 앱이나 웹(ourkit.app)에 로그인한 뒤 <b>내 정보 &gt; 회원 탈퇴</b>에서 바로 지울
            수 있어요. 탈퇴하면:
          </p>
          <ul>
            {WHAT_HAPPENS.map((t) => (
              <li key={t}>{t}</li>
            ))}
            <li>사용 기록·오류 알리기·의견, 알림 토큰, 로그인 유지 정보도 바로 지워요.</li>
          </ul>
          <p className="mt-2">
            함께 쓰던 공간에 남은 기록·사진도 지우고 싶으면 탈퇴 전에 직접 지우거나 아래 연락처로
            알려 주세요. 로그인할 수 없을 때도 연락처로 요청할 수 있어요. 지운 정보는 위 2번의
            기간이 지나면 되살릴 수 없게 지워요.
          </p>
        </Section>

        <Section title="5. 나의 권리">
          <p>
            언제든 내 정보를 보고, 고치고, 지우고, 처리를 멈춰 달라고 요청할 수 있어요. 앱 안에서
            직접 하거나 아래 연락처로 알려 주시면 늦지 않게 처리하고 결과를 알려 드려요.
          </p>
        </Section>

        <Section title="6. 만 14세 미만">
          <p>
            Ourkit 은 만 14세 미만의 가입을 받지 않아요. 처음 로그인할 때 생년월일을 받아 만 14세
            미만이면 가입을 막고, 그때까지 받은 정보(카카오 회원번호·닉네임·프로필 사진)를 바로
            지워요. 생년월일은 저장하지 않아요. 그 밖에 만 14세 미만의 정보가 들어온 것을 알게 되면
            바로 지워요. 만 14세 미만은 가입하지 않고 보호자나 선생님이 보낸 링크로 참여할 수
            있어요. 이때는 닉네임(앱 설정에 따라)과 이 기기의 참여 표시만 쓰니, 닉네임에는 진짜 이름
            대신 별명을 써 주세요.
          </p>
        </Section>

        <Section title="7. 안전하게 지키는 방법">
          <ul>
            <li>모든 연결은 HTTPS 로 암호화해요.</li>
            <li>로그인 표·알림 토큰은 해시하거나 암호화해서 저장해요.</li>
            <li>운영 서버와 데이터베이스는 운영자만 접근할 수 있어요.</li>
            <li>
              직접 만든 앱은 Ourkit 화면과 분리된 칸에서 실행해, 내 정보에 접근하지 못하게 해요.
            </li>
          </ul>
        </Section>

        <Section title="8. 쿠키와 기기 저장소">
          <p>
            웹에서는 로그인을 유지하고 링크 참여자를 알아보려고 쿠키를 써요. 광고·추적용 쿠키는 쓰지
            않아요. 브라우저 설정에서 쿠키를 막을 수 있지만, 그러면 로그인이 유지되지 않아요.
          </p>
        </Section>

        <Section title="9. 개인정보 보호책임자와 연락처">
          <p>개인정보 보호책임자: Ourkit 운영자</p>
          <p className="mt-1">연락처: {contact}</p>
          <p className="mt-2 text-muted">
            개인정보 침해에 대한 상담은 개인정보침해신고센터(국번 없이 118, privacy.kisa.or.kr),
            개인정보분쟁조정위원회(1833-6972, kopico.go.kr)에도 할 수 있어요.
          </p>
        </Section>

        <Section title="10. 바뀌는 경우">
          <p>
            이 방침이 바뀌면 시행 7일 전에 이 화면과 앱 안에서 알려 드려요. 중요한 변경은 30일 전에
            알려 드려요.
          </p>
        </Section>

        <p className="text-muted">
          <Link to="/">Ourkit 으로 돌아가기</Link>
        </p>
      </article>
    </Page>
  );
}

function Section(props: { title: string; id?: string; children: ReactNode }) {
  return (
    <section
      id={props.id}
      aria-labelledby={`${props.id ?? props.title}-h`}
      className="scroll-mt-16"
    >
      <h2 id={`${props.id ?? props.title}-h`} className="text-lg font-semibold">
        {props.title}
      </h2>
      <div className="mt-2">{props.children}</div>
    </section>
  );
}
