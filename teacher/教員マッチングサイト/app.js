/**
 * ============================================================================
 * 【メインプログラム】app.js（統合用コアシステム・認証プロセス除外版）
 * 目次：
 *   [PART 0] データストア管理 ＆ Supabase同期・Realtime購読
 *   [PART 1] 統合用エントリーポイント（外部ユーザー情報での初期化）
 *   [PART 2] 機能①：2層構造プロフィール登録・編集（公開層 / 秘匿層）
 *   [PART 3] 機能②：指導員検索・オファー送信・承認＆2段階個人情報アンロック
 *   [PART 4] 機能③：マッチング成立ペア専用チャット（リアルタイム受信）
 *   [PART 5] 機能④＆⑤：最終評価入力・評価バッジ自動集計（リアルタイム更新）
 * ============================================================================
 */

/* ============================================================================
   [PART 0] データストア管理 ＆ Supabase同期・Realtime購読
   ============================================================================ */
const STORAGE_KEY = "bunkalink_core_db_v1";

const INITIAL_DATA = {
  users: [
    {
      id: "teacher-1",
      role: "teacher",
      email: "tanaka@osaka-city.ed.jp",
      publicProfile: {
        schoolName: "大阪市立〇〇中学校",
        clubName: "吹奏楽部",
        recruitmentNote: "木管・金管セクションの基礎指導をしてくださる音大生を募集しています。"
      },
      privateProfile: {
        realName: "田中 健一（顧問）",
        phone: "06-6000-1111",
        contactEmail: "tanaka@osaka-city.ed.jp",
        resumeUrl: ""
      }
    },
    {
      id: "student-1",
      role: "student",
      email: "sato.music@osaka-ondai.ac.jp",
      publicProfile: {
        university: "大阪音楽大学",
        department: "音楽学部 器楽学科（クラリネット専攻）",
        grade: "3年",
        category: "吹奏楽",
        availableTime: "水曜・金曜 16:00〜18:30 / 土曜午前",
        pr: "中学・高校と吹奏楽部で全国大会に出場しました。初心者にも分かりやすく基礎奏法を指導します！"
      },
      privateProfile: {
        realName: "佐藤 美咲",
        phone: "090-1234-5678",
        contactEmail: "sato.music@osaka-ondai.ac.jp",
        resumeUrl: "https://example.com/resume-sato"
      }
    },
    {
      id: "student-2",
      role: "student",
      email: "suzuki.art@kyoto-art.ac.jp",
      publicProfile: {
        university: "京都芸術大学",
        department: "美術工芸学科 油画コース",
        grade: "4年",
        category: "美術",
        availableTime: "火曜・木曜 16:00〜18:00",
        pr: "デッサン基礎からポスター制作、コンクール作品の講評まで幅広くサポート可能です。"
      },
      privateProfile: {
        realName: "鈴木 翔太",
        phone: "080-9876-5432",
        contactEmail: "suzuki.art@kyoto-art.ac.jp",
        resumeUrl: "https://example.com/portfolio-suzuki"
      }
    }
  ],
  offers: [
    {
      id: "offer-1",
      teacherId: "teacher-1",
      studentId: "student-1",
      conditions: "まずは1ヶ月間の短期試験雇用（毎週水曜 16:00〜18:00）で吹奏楽部の木管パート指導をお願いしたいです。",
      status: "pending",
      createdAt: "2026-12-08"
    }
  ],
  messages: [
    {
      id: "msg-1",
      offerId: "offer-1",
      senderId: "teacher-1",
      text: "オファーをお送りしました。ご検討よろしくお願いいたします！",
      timestamp: "10:00"
    }
  ],
  evaluations: [
    {
      id: "eval-1",
      teacherId: "teacher-1",
      studentId: "student-2",
      schoolName: "大阪市立〇〇中学校",
      score: 5,
      comment: "生徒一人ひとりの目線に立って丁寧にデッサン指導をしていただき、部員のモチベーションが大きく上がりました。",
      createdAt: "2026-11-20"
    }
  ]
};

let db = loadLocalDatabase();
let currentUser = null;
let activeChatOfferId = null;
let realtimeChannel = null;

function loadLocalDatabase() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) return JSON.parse(saved);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_DATA));
  return JSON.parse(JSON.stringify(INITIAL_DATA));
}

function saveLocalDatabase() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

// ----------------------------------------------------------------------------
// Supabaseから全データを取得してローカル状態に同期
// ----------------------------------------------------------------------------
async function syncFromSupabase(externalUser) {
  const userId = externalUser.id;
  const role = externalUser.role || "student";
  const realName = externalUser.realName || "ユーザー";
  const email = externalUser.email || "";

  // 初回利用時にプロフィール行がまだ無ければ自動作成
  const { data: myPub } = await supabaseClient
    .from("public_profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (!myPub) {
    await supabaseClient.from("public_profiles").insert({
      user_id: userId,
      role,
      university_or_school: role === "student" ? "未設定の大学" : "〇〇中学校",
      department_or_club: role === "student" ? "専攻未設定" : "文化部",
      grade: role === "student" ? "1年" : "",
      category: "吹奏楽",
      available_time: "平日放課後",
      pr_or_note: "よろしくお願いいたします。"
    });

    await supabaseClient.from("private_profiles").insert({
      user_id: userId,
      real_name: realName,
      phone: "",
      contact_email: email,
      resume_url: ""
    });
  }

  const [pubRes, privRes, offRes, msgRes, evalRes] = await Promise.all([
    supabaseClient.from("public_profiles").select("*"),
    supabaseClient.from("private_profiles").select("*"),
    supabaseClient.from("offers").select("*").order("created_at", { ascending: false }),
    supabaseClient.from("messages").select("*").order("created_at", { ascending: true }),
    supabaseClient.from("evaluations").select("*").order("created_at", { ascending: false })
  ]);

  const pubList = pubRes.data || [];
  const privList = privRes.data || [];

  db.users = pubList.map((p) => {
    const priv = privList.find((pr) => pr.user_id === p.user_id);
    return {
      id: p.user_id,
      role: p.role,
      email: priv ? priv.contact_email : "",
      publicProfile:
        p.role === "student"
          ? {
              university: p.university_or_school || "",
              department: p.department_or_club || "",
              grade: p.grade || "",
              category: p.category || "吹奏楽",
              availableTime: p.available_time || "",
              pr: p.pr_or_note || ""
            }
          : {
              schoolName: p.university_or_school || "",
              clubName: p.department_or_club || "",
              recruitmentNote: p.pr_or_note || ""
            },
      privateProfile: priv
        ? {
            realName: priv.real_name,
            phone: priv.phone || "",
            contactEmail: priv.contact_email,
            resumeUrl: priv.resume_url || ""
          }
        : null
    };
  });

  db.offers = (offRes.data || []).map((o) => ({
    id: o.id,
    teacherId: o.teacher_id,
    studentId: o.student_id,
    conditions: o.conditions,
    status: o.status,
    createdAt: (o.created_at || "").slice(0, 10)
  }));

  db.messages = (msgRes.data || []).map((m) => ({
    id: m.id,
    offerId: m.offer_id,
    senderId: m.sender_id,
    text: m.text,
    timestamp: formatTime(m.created_at)
  }));

  db.evaluations = (evalRes.data || []).map((ev) => ({
    id: ev.id,
    teacherId: ev.teacher_id,
    studentId: ev.student_id,
    schoolName: ev.school_name || "中学校",
    score: ev.score,
    comment: ev.comment,
    createdAt: (ev.created_at || "").slice(0, 10)
  }));

  currentUser = db.users.find((u) => u.id === userId);
}

function formatTime(isoString) {
  if (!isoString) return "";
  const d = new Date(isoString);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ----------------------------------------------------------------------------
// Supabase Realtime 購読（チャット・評価バッジ・オファー）
// ----------------------------------------------------------------------------
function setupRealtimeSubscriptions(externalUser) {
  if (!CONFIG.USE_SUPABASE || !supabaseClient) return;

  if (realtimeChannel) {
    supabaseClient.removeChannel(realtimeChannel);
  }

  realtimeChannel = supabaseClient
    .channel("bunkalink-realtime")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages" },
      (payload) => {
        const m = payload.new;
        if (db.messages.some((existing) => existing.id === m.id)) return;

        db.messages.push({
          id: m.id,
          offerId: m.offer_id,
          senderId: m.sender_id,
          text: m.text,
          timestamp: formatTime(m.created_at)
        });

        if (activeChatOfferId === m.offer_id) {
          selectChatRoom(activeChatOfferId);
        }
      }
    )
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "evaluations" },
      (payload) => {
        const ev = payload.new;
        if (db.evaluations.some((existing) => existing.id === ev.id)) return;

        db.evaluations.unshift({
          id: ev.id,
          teacherId: ev.teacher_id,
          studentId: ev.student_id,
          schoolName: ev.school_name || "中学校",
          score: ev.score,
          comment: ev.comment,
          createdAt: (ev.created_at || "").slice(0, 10)
        });

        renderInstructorList();
        renderEvaluationTab();
      }
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "offers" },
      async () => {
        await syncFromSupabase(externalUser);
        renderOfferList();
        renderChatRooms();
        renderEvaluationTab();
      }
    )
    .subscribe();
}

// ローカルモード時のタブ間同期
window.addEventListener("storage", (e) => {
  if (e.key === STORAGE_KEY && !CONFIG.USE_SUPABASE && currentUser) {
    db = loadLocalDatabase();
    renderInstructorList();
    renderOfferList();
    if (activeChatOfferId) selectChatRoom(activeChatOfferId);
    else renderChatRooms();
    renderEvaluationTab();
  }
});

/* ============================================================================
   [PART 1] 統合用エントリーポイント（外部ユーザー情報での初期化）
   ============================================================================ */
/**
 * 外部サービスからログイン済みユーザー情報を渡して起動する関数
 * @param {{ id: string, role: 'teacher'|'student', realName?: string, email?: string }} externalUser
 */
window.initBuncollegeApp = async function (externalUser) {
  activeChatOfferId = null;

  if (CONFIG.USE_SUPABASE && supabaseClient) {
    await syncFromSupabase(externalUser);
    setupRealtimeSubscriptions(externalUser);
  } else {
    let user = db.users.find((u) => u.id === externalUser.id);
    if (!user) {
      const role = externalUser.role || "student";
      user = {
        id: externalUser.id,
        role,
        email: externalUser.email || "",
        publicProfile:
          role === "student"
            ? {
                university: "未設定の大学",
                department: "専攻未設定",
                grade: "1年",
                category: "吹奏楽",
                availableTime: "平日放課後",
                pr: "よろしくお願いいたします。"
              }
            : {
                schoolName: "〇〇中学校",
                clubName: "文化部",
                recruitmentNote: "指導員を募集しています。"
              },
        privateProfile: {
          realName: externalUser.realName || "ユーザー",
          phone: "",
          contactEmail: externalUser.email || "",
          resumeUrl: ""
        }
      };
      db.users.push(user);
      saveLocalDatabase();
    }
    currentUser = user;
  }

  const roleLabel = currentUser.role === "teacher" ? "中学校教員" : "大学生指導員";
  const displayName = currentUser.privateProfile?.realName || externalUser.realName || "ユーザー";
  document.getElementById("current-user-info").textContent = `${displayName} 様 [${roleLabel}]`;

  document.getElementById("nav-search").classList.toggle("hidden", currentUser.role !== "teacher");
  const defaultTab = currentUser.role === "teacher" ? "tab-search" : "tab-offers";
  switchTab(defaultTab);
};

/* ============================================================================
   [PART 2] 機能①：2層構造プロフィール登録・編集（公開層 / 秘匿層）
   ============================================================================ */
function renderProfileForm() {
  if (!currentUser) return;
  const pubArea = document.getElementById("public-fields-area");
  const pub = currentUser.publicProfile;
  const priv = currentUser.privateProfile || {};

  if (currentUser.role === "student") {
    pubArea.innerHTML = `
      <div class="form-group">
        <label>大学名</label>
        <input type="text" id="pub-university" value="${pub.university || ""}" required />
      </div>
      <div class="form-group">
        <label>学部・学科・専攻</label>
        <input type="text" id="pub-department" value="${pub.department || ""}" required />
      </div>
      <div class="form-group">
        <label>学年</label>
        <input type="text" id="pub-grade" value="${pub.grade || ""}" required />
      </div>
      <div class="form-group">
        <label>指導可能ジャンル</label>
        <select id="pub-category">
          ${["吹奏楽", "美術", "技術", "合唱", "演劇"]
            .map((c) => `<option value="${c}" ${pub.category === c ? "selected" : ""}>${c}</option>`)
            .join("")}
        </select>
      </div>
      <div class="form-group">
        <label>指導可能日時</label>
        <input type="text" id="pub-time" value="${pub.availableTime || ""}" />
      </div>
      <div class="form-group">
        <label>自己PR・指導経験</label>
        <textarea id="pub-pr" rows="3">${pub.pr || ""}</textarea>
      </div>
    `;
    document.getElementById("resume-field-group").classList.remove("hidden");
  } else {
    pubArea.innerHTML = `
      <div class="form-group">
        <label>学校名</label>
        <input type="text" id="pub-school" value="${pub.schoolName || ""}" required />
      </div>
      <div class="form-group">
        <label>担当部活名</label>
        <input type="text" id="pub-club" value="${pub.clubName || ""}" required />
      </div>
      <div class="form-group">
        <label>募集条件・求める指導内容</label>
        <textarea id="pub-note" rows="4">${pub.recruitmentNote || ""}</textarea>
      </div>
    `;
    document.getElementById("resume-field-group").classList.add("hidden");
  }

  document.getElementById("prof-realname").value = priv.realName || "";
  document.getElementById("prof-phone").value = priv.phone || "";
  document.getElementById("prof-contact-email").value = priv.contactEmail || "";
  document.getElementById("prof-resume").value = priv.resumeUrl || "";
}

function initProfileEvents() {
  document.getElementById("profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentUser) return;

    if (currentUser.role === "student") {
      currentUser.publicProfile = {
        university: document.getElementById("pub-university").value,
        department: document.getElementById("pub-department").value,
        grade: document.getElementById("pub-grade").value,
        category: document.getElementById("pub-category").value,
        availableTime: document.getElementById("pub-time").value,
        pr: document.getElementById("pub-pr").value
      };
    } else {
      currentUser.publicProfile = {
        schoolName: document.getElementById("pub-school").value,
        clubName: document.getElementById("pub-club").value,
        recruitmentNote: document.getElementById("pub-note").value
      };
    }

    currentUser.privateProfile = {
      realName: document.getElementById("prof-realname").value,
      phone: document.getElementById("prof-phone").value,
      contactEmail: document.getElementById("prof-contact-email").value,
      resumeUrl: document.getElementById("prof-resume").value
    };

    if (CONFIG.USE_SUPABASE && supabaseClient) {
      const pubPayload =
        currentUser.role === "student"
          ? {
              user_id: currentUser.id,
              role: "student",
              university_or_school: currentUser.publicProfile.university,
              department_or_club: currentUser.publicProfile.department,
              grade: currentUser.publicProfile.grade,
              category: currentUser.publicProfile.category,
              available_time: currentUser.publicProfile.availableTime,
              pr_or_note: currentUser.publicProfile.pr
            }
          : {
              user_id: currentUser.id,
              role: "teacher",
              university_or_school: currentUser.publicProfile.schoolName,
              department_or_club: currentUser.publicProfile.clubName,
              pr_or_note: currentUser.publicProfile.recruitmentNote
            };

      const { error: pubErr } = await supabaseClient.from("public_profiles").upsert(pubPayload);
      const { error: privErr } = await supabaseClient.from("private_profiles").upsert({
        user_id: currentUser.id,
        real_name: currentUser.privateProfile.realName,
        phone: currentUser.privateProfile.phone,
        contact_email: currentUser.privateProfile.contactEmail,
        resume_url: currentUser.privateProfile.resumeUrl
      });

      if (pubErr || privErr) {
        return alert("保存エラー: " + (pubErr?.message || privErr?.message));
      }
    } else {
      const idx = db.users.findIndex((u) => u.id === currentUser.id);
      if (idx !== -1) db.users[idx] = currentUser;
      saveLocalDatabase();
    }

    alert("公開プロフィールと秘匿情報を保存しました。");
  });
}

/* ============================================================================
   [PART 3] 機能②：指導員検索・オファー送信・承認＆2段階個人情報アンロック
   ============================================================================ */
function renderInstructorList() {
  const listEl = document.getElementById("instructor-list");
  if (!listEl) return;
  const category = document.getElementById("filter-category").value;
  const keyword = document.getElementById("filter-keyword").value.toLowerCase();

  const students = db.users.filter((u) => u.role === "student");
  const filtered = students.filter((s) => {
    const pub = s.publicProfile;
    const matchCat = category === "all" || pub.category === category;
    const text = `${pub.university} ${pub.department} ${pub.pr} ${pub.category}`.toLowerCase();
    const matchKey = !keyword || text.includes(keyword);
    return matchCat && matchKey;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<p>条件に一致する指導員が見つかりませんでした。</p>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((student) => {
      const pub = student.publicProfile;
      const badgeInfo = calculateStudentBadges(student.id);
      return `
        <div class="card instructor-card">
          <div>
            <div class="tag-row">
              <span class="category-tag">${pub.category}</span>
            </div>
            <h3>${pub.university} ${pub.grade}</h3>
            <p style="font-size:0.85rem; color:#475569; margin-bottom:8px;">${pub.department}</p>
            <p style="font-size:0.9rem; margin-bottom:8px;">${pub.pr}</p>
            <p style="font-size:0.82rem; color:#64748b;">📅 指導可能：${pub.availableTime}</p>
            
            <div class="eval-badge-box">
              ${badgeInfo.badgeHtml}
              <div>指導実績：<strong>${badgeInfo.count}件</strong> / 平均評価：<strong>${badgeInfo.avgText}</strong></div>
            </div>
          </div>
          <button class="btn btn-primary btn-block" onclick="openOfferModal('${student.id}')">
            この指導員にオファーを送る
          </button>
        </div>
      `;
    })
    .join("");
}

window.openOfferModal = function (studentId) {
  const student = db.users.find((u) => u.id === studentId);
  if (!student) return;
  document.getElementById("modal-target-id").value = student.id;
  document.getElementById("modal-target-name").textContent =
    `${student.publicProfile.university}（${student.publicProfile.category}）`;
  document.getElementById("offer-modal").classList.remove("hidden");
};

function initOfferEvents() {
  document.getElementById("filter-category").addEventListener("change", renderInstructorList);
  document.getElementById("filter-keyword").addEventListener("input", renderInstructorList);

  document.getElementById("close-modal-btn").addEventListener("click", () => {
    document.getElementById("offer-modal").classList.add("hidden");
  });

  document.getElementById("offer-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const studentId = document.getElementById("modal-target-id").value;
    const conditions = document.getElementById("offer-conditions").value.trim();

    if (CONFIG.USE_SUPABASE && supabaseClient) {
      const { data, error } = await supabaseClient
        .from("offers")
        .insert({
          teacher_id: currentUser.id,
          student_id: studentId,
          conditions,
          status: "pending"
        })
        .select()
        .single();

      if (error) return alert("オファー送信エラー: " + error.message);

      if (!db.offers.some((o) => o.id === data.id)) {
        db.offers.unshift({
          id: data.id,
          teacherId: data.teacher_id,
          studentId: data.student_id,
          conditions: data.conditions,
          status: data.status,
          createdAt: (data.created_at || "").slice(0, 10)
        });
      }
    } else {
      db.offers.unshift({
        id: `offer-${Date.now()}`,
        teacherId: currentUser.id,
        studentId,
        conditions,
        status: "pending",
        createdAt: new Date().toISOString().slice(0, 10)
      });
      saveLocalDatabase();
    }

    document.getElementById("offer-modal").classList.add("hidden");
    document.getElementById("offer-conditions").value = "";
    alert("オファーを送信しました（ステータス：pending）。相手が承認すると連絡先が開示されます。");
    switchTab("tab-offers");
  });
}

function renderOfferList() {
  const container = document.getElementById("offer-list");
  if (!container || !currentUser) return;

  const myOffers = db.offers.filter(
    (o) => o.teacherId === currentUser.id || o.studentId === currentUser.id
  );

  if (myOffers.length === 0) {
    container.innerHTML = `<div class="card">現在、送受信したオファーはありません。</div>`;
    return;
  }

  container.innerHTML = myOffers
    .map((offer) => {
      const teacher = db.users.find((u) => u.id === offer.teacherId);
      const student = db.users.find((u) => u.id === offer.studentId);
      if (!teacher || !student) return "";

      const isApproved = offer.status === "approved";

      const statusMap = {
        pending: `<span class="status-badge status-pending">承認待ち (pending)</span>`,
        approved: `<span class="status-badge status-approved">マッチング成立 (approved)</span>`,
        rejected: `<span class="status-badge status-rejected">辞退 (rejected)</span>`
      };

      const partner = currentUser.role === "teacher" ? student : teacher;
      const partnerPublicTitle =
        currentUser.role === "teacher"
          ? `${student.publicProfile.university} ${student.publicProfile.department}`
          : `${teacher.publicProfile.schoolName}（${teacher.publicProfile.clubName}）`;

      let secretHtml = "";
      if (isApproved && partner.privateProfile) {
        secretHtml = `
          <div class="secret-box secret-unlocked">
            <strong>🔓 秘匿情報アンロック済み（当事者間のみ開示）</strong>
            <ul style="margin-top:6px; padding-left:18px;">
              <li><strong>本名：</strong>${partner.privateProfile.realName}</li>
              <li><strong>電話番号：</strong>${partner.privateProfile.phone || "未登録"}</li>
              <li><strong>連絡用メール：</strong>${partner.privateProfile.contactEmail}</li>
              ${
                partner.privateProfile.resumeUrl
                  ? `<li><strong>履歴書・資料：</strong><a href="${partner.privateProfile.resumeUrl}" target="_blank">資料を確認する</a></li>`
                  : ""
              }
            </ul>
          </div>
        `;
      } else {
        secretHtml = `
          <div class="secret-box secret-locked">
            🔒 相手の<strong>本名・電話番号・メールアドレス・履歴書</strong>は、オファー承認（マッチング成立）後に自動開示されます。
          </div>
        `;
      }

      const actionButtons =
        currentUser.role === "student" && offer.status === "pending"
          ? `
            <div style="margin-top:12px; display:flex; gap:8px;">
              <button class="btn btn-primary btn-sm" onclick="respondOffer('${offer.id}', 'approved')">
                オファーを承認する（連絡先を開示）
              </button>
              <button class="btn btn-outline btn-sm" onclick="respondOffer('${offer.id}', 'rejected')">
                辞退する
              </button>
            </div>
          `
          : "";

      return `
        <div class="card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <strong>相手：${partnerPublicTitle}</strong>
            ${statusMap[offer.status]}
          </div>
          <p style="font-size:0.9rem; background:#f8fafc; padding:10px; border-radius:6px;">
            <strong>指導条件：</strong>${offer.conditions}
          </p>
          ${secretHtml}
          ${actionButtons}
        </div>
      `;
    })
    .join("");
}

window.respondOffer = async function (offerId, newStatus) {
  if (CONFIG.USE_SUPABASE && supabaseClient) {
    const { error } = await supabaseClient
      .from("offers")
      .update({ status: newStatus })
      .eq("id", offerId);

    if (error) return alert("更新エラー: " + error.message);

    await syncFromSupabase({
      id: currentUser.id,
      role: currentUser.role,
      realName: currentUser.privateProfile?.realName,
      email: currentUser.email
    });
  } else {
    const offer = db.offers.find((o) => o.id === offerId);
    if (offer) offer.status = newStatus;
    saveLocalDatabase();
  }

  if (newStatus === "approved") {
    alert("オファーを承認しました！双方の連絡先が開示され、専用チャットが利用可能になりました。");
  }
  renderOfferList();
};

/* ============================================================================
   [PART 4] 機能③：マッチング成立ペア専用チャット（リアルタイム対応）
   ============================================================================ */
function renderChatRooms() {
  const roomList = document.getElementById("chat-room-list");
  if (!roomList || !currentUser) return;

  const approvedOffers = db.offers.filter(
    (o) =>
      o.status === "approved" &&
      (o.teacherId === currentUser.id || o.studentId === currentUser.id)
  );

  if (approvedOffers.length === 0) {
    roomList.innerHTML = `<li style="font-size:0.82rem; color:#64748b;">承認済みのマッチングがありません</li>`;
    document.getElementById("chat-form").classList.add("hidden");
    return;
  }

  roomList.innerHTML = approvedOffers
    .map((offer) => {
      const partnerId = currentUser.role === "teacher" ? offer.studentId : offer.teacherId;
      const partner = db.users.find((u) => u.id === partnerId);
      const partnerName = partner?.privateProfile?.realName || "マッチング相手";
      const isActive = offer.id === activeChatOfferId ? "active" : "";
      return `
        <li class="chat-room-item ${isActive}" onclick="selectChatRoom('${offer.id}')">
          ${partnerName}
        </li>
      `;
    })
    .join("");

  if (!activeChatOfferId && approvedOffers.length > 0) {
    selectChatRoom(approvedOffers[0].id);
  }
}

window.selectChatRoom = function (offerId) {
  activeChatOfferId = offerId;
  const offer = db.offers.find((o) => o.id === offerId);
  if (!offer) return;

  const partnerId = currentUser.role === "teacher" ? offer.studentId : offer.teacherId;
  const partner = db.users.find((u) => u.id === partnerId);
  const partnerName = partner?.privateProfile?.realName || "マッチング相手";

  document.getElementById("chat-header").textContent = `${partnerName} さんとの専用チャット`;
  document.getElementById("chat-form").classList.remove("hidden");

  const msgs = db.messages.filter((m) => m.offerId === offerId);
  const msgContainer = document.getElementById("chat-messages");
  msgContainer.innerHTML = msgs
    .map((m) => {
      const isMine = m.senderId === currentUser.id;
      return `
        <div class="msg-bubble ${isMine ? "msg-mine" : "msg-other"}">
          <div>${m.text}</div>
          <small style="opacity:0.75; font-size:0.72rem;">${m.timestamp}</small>
        </div>
      `;
    })
    .join("");
  msgContainer.scrollTop = msgContainer.scrollHeight;
  renderChatRooms();
};

function initChatEvents() {
  document.getElementById("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeChatOfferId) return;
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) return;

    input.value = "";

    if (CONFIG.USE_SUPABASE && supabaseClient) {
      const { data, error } = await supabaseClient
        .from("messages")
        .insert({
          offer_id: activeChatOfferId,
          sender_id: currentUser.id,
          text
        })
        .select()
        .single();

      if (error) return alert("送信エラー: " + error.message);

      if (!db.messages.some((m) => m.id === data.id)) {
        db.messages.push({
          id: data.id,
          offerId: data.offer_id,
          senderId: data.sender_id,
          text: data.text,
          timestamp: formatTime(data.created_at)
        });
      }
      selectChatRoom(activeChatOfferId);
      return;
    }

    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    db.messages.push({
      id: `msg-${Date.now()}`,
      offerId: activeChatOfferId,
      senderId: currentUser.id,
      text,
      timestamp: timeStr
    });
    saveLocalDatabase();
    selectChatRoom(activeChatOfferId);
  });
}

/* ============================================================================
   [PART 5] 機能④＆⑤：最終評価入力・評価バッジ自動集計（リアルタイム更新）
   ============================================================================ */
function calculateStudentBadges(studentId) {
  const evals = db.evaluations.filter((ev) => ev.studentId === studentId);
  const count = evals.length;
  if (count === 0) {
    return {
      count: 0,
      avg: 0,
      avgText: "未評価（新規）",
      badgeHtml: `<span class="badge-pill" style="background:#64748b;">🔰 新規登録指導員</span>`
    };
  }
  const sum = evals.reduce((acc, cur) => acc + Number(cur.score), 0);
  const avg = (sum / count).toFixed(1);

  let badgeHtml = `<span class="badge-pill">🏫 学校認定実績あり</span>`;
  if (avg >= 4.5) {
    badgeHtml = `<span class="badge-pill">🏅 学校認定・優良指導エキスパート</span>`;
  }

  return { count, avg, avgText: `★ ${avg} / 5.0`, badgeHtml };
}

function renderEvaluationTab() {
  if (!currentUser) return;
  const teacherSec = document.getElementById("teacher-eval-section");
  const summaryArea = document.getElementById("badge-summary-area");

  if (currentUser.role === "teacher") {
    teacherSec.classList.remove("hidden");
    const approvedOffers = db.offers.filter(
      (o) => o.teacherId === currentUser.id && o.status === "approved"
    );
    const select = document.getElementById("eval-target-select");

    if (approvedOffers.length === 0) {
      select.innerHTML = `<option value="">評価可能なマッチング成立済み指導員がいません</option>`;
    } else {
      select.innerHTML = approvedOffers
        .map((o) => {
          const st = db.users.find((u) => u.id === o.studentId);
          const name = st?.privateProfile?.realName || "指導員";
          const univ = st?.publicProfile?.university || "";
          return `<option value="${st.id}">${name}（${univ}）</option>`;
        })
        .join("");
    }

    const myEvals = db.evaluations.filter((ev) => ev.teacherId === currentUser.id);
    summaryArea.innerHTML = `
      <h3>送信済みの指導評価レポート一覧</h3>
      ${
        myEvals.length === 0
          ? "<p style='margin-top:8px;'>まだ評価レポートはありません。</p>"
          : myEvals
              .map((ev) => {
                const st = db.users.find((u) => u.id === ev.studentId);
                const name = st?.privateProfile?.realName || "指導員";
                return `
                  <div style="border-bottom:1px solid #e2e8f0; padding:12px 0;">
                    <strong>対象：${name}</strong>（評価：★${ev.score}）
                    <p style="font-size:0.9rem; margin-top:4px;">${ev.comment}</p>
                  </div>
                `;
              })
              .join("")
      }
    `;
  } else {
    teacherSec.classList.add("hidden");
    const badgeInfo = calculateStudentBadges(currentUser.id);
    const myEvals = db.evaluations.filter((ev) => ev.studentId === currentUser.id);

    summaryArea.innerHTML = `
      <h3>あなたの獲得実績バッジ・評価スコア</h3>
      <div class="eval-badge-box" style="margin:12px 0;">
        ${badgeInfo.badgeHtml}
        <p style="margin-top:6px;">累計指導実績：<strong>${badgeInfo.count}件</strong> / 総合評価スコア：<strong>${badgeInfo.avgText}</strong></p>
      </div>
      <h4 style="margin-top:16px;">中学校教員からの評価コメント</h4>
      ${
        myEvals.length === 0
          ? "<p style='margin-top:8px; color:#64748b;'>まだ評価コメントはありません。指導終了後に自動反映されます。</p>"
          : myEvals
              .map(
                (ev) => `
                  <div style="border-bottom:1px solid #e2e8f0; padding:12px 0;">
                    <strong>${ev.schoolName}</strong>（評価：★${ev.score} / ${ev.createdAt}）
                    <p style="font-size:0.9rem; margin-top:4px;">${ev.comment}</p>
                  </div>
                `
              )
              .join("")
      }
    `;
  }
}

function initEvaluationEvents() {
  document.getElementById("eval-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const studentId = document.getElementById("eval-target-select").value;
    if (!studentId) return alert("評価対象の指導員を選択してください。");

    const score = Number(document.getElementById("eval-score").value);
    const comment = document.getElementById("eval-comment").value.trim();
    const schoolName = currentUser.publicProfile.schoolName || "中学校";

    if (CONFIG.USE_SUPABASE && supabaseClient) {
      const { data, error } = await supabaseClient
        .from("evaluations")
        .insert({
          teacher_id: currentUser.id,
          student_id: studentId,
          school_name: schoolName,
          score,
          comment
        })
        .select()
        .single();

      if (error) return alert("評価送信エラー: " + error.message);

      if (!db.evaluations.some((ev) => ev.id === data.id)) {
        db.evaluations.unshift({
          id: data.id,
          teacherId: data.teacher_id,
          studentId: data.student_id,
          schoolName: data.school_name,
          score: data.score,
          comment: data.comment,
          createdAt: (data.created_at || "").slice(0, 10)
        });
      }
    } else {
      db.evaluations.unshift({
        id: `eval-${Date.now()}`,
        teacherId: currentUser.id,
        studentId,
        schoolName,
        score,
        comment,
        createdAt: new Date().toISOString().slice(0, 10)
      });
      saveLocalDatabase();
    }

    document.getElementById("eval-comment").value = "";
    alert("最終評価を送信しました！指導員のプロフィールに実績バッジがリアルタイム反映されました。");
    renderEvaluationTab();
  });
}

/* ============================================================================
   ナビゲーション制御・イベント初期化
   ============================================================================ */
function switchTab(targetId) {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.target === targetId);
  });
  document.querySelectorAll(".tab-content").forEach((sec) => {
    sec.classList.toggle("hidden", sec.id !== targetId);
  });

  if (targetId === "tab-search") renderInstructorList();
  if (targetId === "tab-offers") renderOfferList();
  if (targetId === "tab-chat") renderChatRooms();
  if (targetId === "tab-eval") renderEvaluationTab();
  if (targetId === "tab-profile") renderProfileForm();
}

document.addEventListener("DOMContentLoaded", () => {
  initProfileEvents();
  initOfferEvents();
  initChatEvents();
  initEvaluationEvents();

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.target));
  });

  // ▼ 単体動作確認用（他サービス統合時は削除し、統合先から initBuncollegeApp() を呼び出す）
  window.initBuncollegeApp({
    id: "teacher-1",
    role: "teacher",
    realName: "田中 健一（顧問）",
    email: "tanaka@osaka-city.ed.jp"
  });
});