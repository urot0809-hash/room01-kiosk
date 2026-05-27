import { useState, useEffect, useCallback } from "react";

// ============================================================
// 設定（ここを変更）
// ============================================================
// ▼ GASデプロイ後にURLをここに貼る
const GAS_URL = "https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec";

const CONFIG = {
  shopName: "THE ROOM 01",
  unitMinutes: 30,
  firstPrice: 300,   // 最初の30分
  extraPrice: 250,   // 以降30分ごと
  dailyCap: 1500,
  freeMinutes: 0,
  desks: [
    { id: "A1", label: "A-1" },
    { id: "A2", label: "A-2" },
    { id: "A3", label: "A-3" },
    { id: "B1", label: "B-1" },
    { id: "B2", label: "B-2" },
    { id: "B3", label: "B-3" },
  ],
};

// ============================================================
// ユーティリティ
// ============================================================
function calcFee(elapsedSec) {
  const min = elapsedSec / 60;
  const billable = Math.max(0, min - CONFIG.freeMinutes);
  if (billable <= 0) return 0;
  const units = Math.ceil(billable / CONFIG.unitMinutes);
  const fee = CONFIG.firstPrice + Math.max(0, units - 1) * CONFIG.extraPrice;
  return Math.min(fee, CONFIG.dailyCap);
}

function calcBreakdown(elapsedSec) {
  const min = elapsedSec / 60;
  const billable = Math.max(0, min - CONFIG.freeMinutes);
  if (billable <= 0) return [];
  const units = Math.ceil(billable / CONFIG.unitMinutes);
  const rows = [{ label: "最初の30分", amount: CONFIG.firstPrice }];
  if (units > 1) rows.push({ label: `延長 × ${units - 1}ブロック`, amount: (units - 1) * CONFIG.extraPrice });
  return rows;
}

// ログをGASに送信
async function sendLog(deskId, startTime, endTime, elapsedSec, fee) {
  if (!GAS_URL || GAS_URL.includes("YOUR_SCRIPT_ID")) return; // URL未設定時はスキップ
  const blocks = Math.ceil(Math.max(0, elapsedSec / 60 - CONFIG.freeMinutes) / CONFIG.unitMinutes);
  try {
    await fetch(GAS_URL, {
      method: "POST",
      mode: "no-cors", // GASはCORSに制限があるためno-cors
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deskId, startTime, endTime, elapsedSec, fee, blocks }),
    });
  } catch (err) {
    console.warn("ログ送信失敗（無視して続行）:", err);
  }
}

function fmtTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
  return `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
}

function fmtClock(d) {
  return d.toLocaleTimeString("ja-JP", { hour:"2-digit", minute:"2-digit" });
}

function fmtDate(d) {
  return d.toLocaleDateString("ja-JP", { month:"long", day:"numeric", weekday:"short" });
}

// ============================================================
// メインアプリ
// ============================================================
export default function App() {
  // deskStates: { [id]: { startTime: number } | null }
  const [deskStates, setDeskStates] = useState(() => {
    const init = {};
    CONFIG.desks.forEach(d => { init[d.id] = null; });
    return init;
  });

  const [now, setNow] = useState(Date.now());
  const [modal, setModal] = useState(null);
  // modal: { type: "start"|"end"|"receipt", deskId, fee?, elapsed? }

  // 毎秒更新
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // ストレージ復元
  useEffect(() => {
    async function load() {
      try {
        const res = await window.storage.get("desk-states");
        if (res?.value) {
          setDeskStates(JSON.parse(res.value));
        }
      } catch {}
    }
    load();
  }, []);

  async function persist(newStates) {
    try {
      await window.storage.set("desk-states", JSON.stringify(newStates));
    } catch {}
  }

  function elapsed(deskId) {
    const st = deskStates[deskId];
    if (!st) return 0;
    return Math.floor((now - st.startTime) / 1000);
  }

  function handleDeskTap(desk) {
    const inUse = !!deskStates[desk.id];
    if (!inUse) {
      setModal({ type: "start", deskId: desk.id });
    } else {
      const e = elapsed(desk.id);
      const f = calcFee(e);
      setModal({ type: "end", deskId: desk.id, elapsed: e, fee: f });
    }
  }

  function confirmStart() {
    const id = modal.deskId;
    const next = { ...deskStates, [id]: { startTime: Date.now() } };
    setDeskStates(next);
    persist(next);
    setModal(null);
  }

  function confirmEnd() {
    const id = modal.deskId;
    const e = elapsed(id);
    const f = calcFee(e);
    setModal({ type: "receipt", deskId: id, elapsed: e, fee: f });
  }

  function confirmPaid() {
    const id = modal.deskId;
    // ログ送信（非同期・失敗しても処理は続く）
    const st = deskStates[id];
    if (st) {
      sendLog(id, st.startTime, Date.now(), modal.elapsed, modal.fee);
    }
    const next = { ...deskStates, [id]: null };
    setDeskStates(next);
    persist(next);
    setModal(null);
  }

  const inUseCount = CONFIG.desks.filter(d => deskStates[d.id]).length;
  const nowDate = new Date(now);

  return (
    <div style={S.root}>
      <style>{`
        @keyframes pulse {
          0%, 100% { box-shadow: 0 0 32px rgba(74,222,128,0.45), 0 4px 16px rgba(0,0,0,0.4); transform: scale(1); }
          50% { box-shadow: 0 0 52px rgba(74,222,128,0.7), 0 4px 20px rgba(0,0,0,0.4); transform: scale(1.015); }
        }
      `}</style>
      {/* 背景グリッド */}
      <div style={S.bgGrid} />

      {/* ヘッダー */}
      <header style={S.header}>
        <div style={S.headerLeft}>
          <span style={S.logo}>{CONFIG.shopName}</span>
          <span style={S.headerSub}>セルフチェックイン</span>
        </div>
        <div style={S.headerRight}>
          <div style={S.clock}>{fmtClock(nowDate)}</div>
          <div style={S.date}>{fmtDate(nowDate)}</div>
        </div>
      </header>

      {/* 稼働サマリー */}
      <div style={S.summary}>
        <div style={S.summaryItem}>
          <span style={S.summaryNum}>{CONFIG.desks.length - inUseCount}</span>
          <span style={S.summaryLabel}>空き席</span>
        </div>
        <div style={S.summaryDivider} />
        <div style={S.summaryItem}>
          <span style={{ ...S.summaryNum, color: "#f5a623" }}>{inUseCount}</span>
          <span style={S.summaryLabel}>利用中</span>
        </div>
        <div style={S.summaryDivider} />
        <div style={S.summaryItem}>
          <span style={S.summaryNum}>¥{CONFIG.firstPrice}</span>
          <span style={S.summaryLabel}>最初の30分 / 延長¥{CONFIG.extraPrice}</span>
        </div>
      </div>

      {/* デスクグリッド */}
      <div style={S.grid}>
        {CONFIG.desks.map((desk) => {
          const inUse = !!deskStates[desk.id];
          const e = elapsed(desk.id);
          const fee = inUse ? calcFee(e) : 0;
          const nextBlock = inUse
            ? CONFIG.unitMinutes - (Math.floor(e / 60) % CONFIG.unitMinutes)
            : CONFIG.unitMinutes;

          return (
            <button
              key={desk.id}
              style={{ ...S.deskCard, ...(inUse ? S.deskCardInUse : S.deskCardFree) }}
              onClick={() => handleDeskTap(desk)}
            >
              {/* ステータスドット */}
              <div style={{ ...S.dot, background: inUse ? "#f5a623" : "#4ade80" }} />

              {/* 席番号 */}
              <div style={S.deskLabel}>席 {desk.label}</div>

              {/* 状態表示 */}
              {inUse ? (
                <>
                  <div style={S.timerBig}>{fmtTime(e)}</div>
                  <div style={S.feeLive}>¥{fee.toLocaleString()}</div>
                  <div style={S.nextBlock}>次の課金まで {nextBlock}分</div>
                  <div style={S.actionHint}>タップして終了・精算</div>
                </>
              ) : (
                <>
                  <div style={S.freeIcon}>🟢</div>
                  <div style={S.freeLabel}>空き</div>
                  <div style={S.actionHint}>タップして利用開始</div>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* 不正利用警告バナー */}
      <div style={S.warningBanner}>
        <span style={S.warningIcon}>⚠️</span>
        <span style={S.warningText}>
          不正利用（未払い・タイマー操作）が発覚した場合、<strong style={{color:"#ff4444"}}>罰金3万円を請求し警察に通報します。</strong>
          &nbsp;当施設は防犯カメラで24時間記録しています。
        </span>
      </div>

      {/* フッター */}
      <div style={S.footer}>
        防犯カメラ設置中・記録保存中　|　ご不明点はInstagramまたはLINEへ
      </div>

      {/* ===== モーダル ===== */}
      {modal && (
        <div style={S.overlay} onClick={() => setModal(null)}>
          <div style={S.modalBox} onClick={e => e.stopPropagation()}>

            {/* 利用開始確認 */}
            {modal.type === "start" && (
              <>
                <div style={S.modalIcon}>🪑</div>
                <div style={S.modalTitle}>席 {CONFIG.desks.find(d=>d.id===modal.deskId)?.label} を利用しますか？</div>
                <div style={S.modalSub}>
                  最初の30分 ¥{CONFIG.firstPrice}　延長30分 ¥{CONFIG.extraPrice}　上限 ¥{CONFIG.dailyCap.toLocaleString()}
                </div>
                <div style={S.modalBtns}>
                  <button style={S.btnCancel} onClick={() => setModal(null)}>キャンセル</button>
                  <button style={S.btnConfirm} onClick={confirmStart}>▶ 利用開始</button>
                </div>
              </>
            )}

            {/* 終了確認 */}
            {modal.type === "end" && (
              <>
                <div style={S.modalIcon}>⏱</div>
                <div style={S.modalTitle}>利用を終了しますか？</div>
                <div style={S.modalSub}>席 {CONFIG.desks.find(d=>d.id===modal.deskId)?.label}</div>
                <div style={S.endSummary}>
                  <div style={S.endRow}><span>利用時間</span><span>{fmtTime(modal.elapsed)}</span></div>
                  <div style={S.endRow}><span>料金</span><span style={S.endFee}>¥{modal.fee.toLocaleString()}</span></div>
                </div>
                <div style={S.modalBtns}>
                  <button style={S.btnCancel} onClick={() => setModal(null)}>戻る</button>
                  <button style={S.btnEnd} onClick={confirmEnd}>終了して精算へ</button>
                </div>
              </>
            )}

            {/* 精算レシート */}
            {modal.type === "receipt" && (
              <>
                <div style={S.modalIcon}>💳</div>
                <div style={S.modalTitle}>お支払い</div>
                <div style={S.receipt}>
                  <div style={S.receiptDesk}>席 {CONFIG.desks.find(d=>d.id===modal.deskId)?.label}</div>
                  <div style={S.receiptDash} />
                  <div style={S.receiptRow}><span>利用時間</span><span>{fmtTime(modal.elapsed)}</span></div>
                  {calcBreakdown(modal.elapsed).map((row, i) => (
                    <div key={i} style={S.receiptRow}><span>{row.label}</span><span>¥{row.amount.toLocaleString()}</span></div>
                  ))}
                  <div style={S.receiptDash} />
                  <div style={S.receiptTotal}>
                    <span>合計</span>
                    <span style={S.receiptAmt}>¥{modal.fee.toLocaleString()}</span>
                  </div>
                </div>

                <div style={S.paypayBox}>
                  <div style={S.paypayLabel}>💳 PayPayで支払う</div>
                  <div style={S.paypayAmt}>¥{modal.fee.toLocaleString()}</div>
                  <div style={S.paypayNote}>
                    入口のPayPayコードをスキャンし<br/>
                    <strong>¥{modal.fee.toLocaleString()}</strong> を入力してください
                  </div>
                </div>

                <div style={S.cameraBox}>
                  <div style={S.cameraTitle}>📷 防犯カメラへの記録をお願いします</div>
                  <div style={S.cameraSteps}>
                    <div style={S.cameraStep}><span style={S.cameraNum}>1</span>PayPayの支払い完了画面を表示</div>
                    <div style={S.cameraStep}><span style={S.cameraNum}>2</span>カメラに向けて<strong style={{color:"#fff"}}> 3秒間かざす</strong></div>
                    <div style={S.cameraStep}><span style={S.cameraNum}>3</span>下の「完了」ボタンを押す</div>
                  </div>
                  <div style={S.cameraWarn}>未記録の場合、防犯映像と照合します</div>
                </div>

                <button style={S.btnPaid} onClick={confirmPaid}>
                  ✅ カメラに記録した・席を開放
                </button>
                <div style={S.paidNote}>※ 支払い完了画面をかざしてからボタンを押してください</div>
              </>
            )}

          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// スタイル
// ============================================================
const S = {
  root: {
    minHeight: "100vh",
    background: "#07070f",
    color: "#fff",
    fontFamily: "'Noto Sans JP', 'Hiragino Sans', sans-serif",
    display: "flex",
    flexDirection: "column",
    position: "relative",
    overflow: "hidden",
  },
  bgGrid: {
    position: "fixed",
    inset: 0,
    backgroundImage: `
      linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)
    `,
    backgroundSize: "40px 40px",
    pointerEvents: "none",
    zIndex: 0,
  },
  header: {
    position: "relative",
    zIndex: 1,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "16px 28px",
    borderBottom: "1px solid rgba(255,255,255,0.07)",
    background: "rgba(0,0,0,0.4)",
    backdropFilter: "blur(8px)",
  },
  headerLeft: { display: "flex", alignItems: "baseline", gap: 14 },
  logo: {
    fontSize: 20,
    fontWeight: 800,
    letterSpacing: "0.15em",
    color: "#e0c97f",
  },
  headerSub: {
    fontSize: 12,
    color: "rgba(255,255,255,0.35)",
    letterSpacing: "0.08em",
  },
  headerRight: { textAlign: "right" },
  clock: { fontSize: 28, fontWeight: 700, letterSpacing: "0.05em", lineHeight: 1 },
  date: { fontSize: 12, color: "rgba(255,255,255,0.4)", marginTop: 2 },

  summary: {
    position: "relative",
    zIndex: 1,
    display: "flex",
    justifyContent: "center",
    gap: 0,
    padding: "14px 0",
    background: "rgba(255,255,255,0.03)",
    borderBottom: "1px solid rgba(255,255,255,0.06)",
  },
  summaryItem: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    padding: "0 36px",
    gap: 2,
  },
  summaryNum: {
    fontSize: 26,
    fontWeight: 800,
    color: "#fff",
    lineHeight: 1,
  },
  summaryLabel: {
    fontSize: 11,
    color: "rgba(255,255,255,0.4)",
    letterSpacing: "0.08em",
  },
  summaryDivider: {
    width: 1,
    background: "rgba(255,255,255,0.1)",
    margin: "4px 0",
  },

  grid: {
    position: "relative",
    zIndex: 1,
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: 16,
    padding: "20px 20px",
    flex: 1,
  },

  deskCard: {
    position: "relative",
    borderRadius: 16,
    padding: "20px 16px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    cursor: "pointer",
    border: "none",
    transition: "transform 0.1s, box-shadow 0.1s",
    minHeight: 180,
  },
  deskCardFree: {
    background: "rgba(74,222,128,0.07)",
    border: "1.5px solid rgba(74,222,128,0.25)",
    boxShadow: "0 4px 24px rgba(74,222,128,0.08)",
  },
  deskCardInUse: {
    background: "rgba(245,166,35,0.08)",
    border: "1.5px solid rgba(245,166,35,0.35)",
    boxShadow: "0 4px 24px rgba(245,166,35,0.12)",
  },

  dot: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 10,
    height: 10,
    borderRadius: "50%",
  },
  deskLabel: {
    fontSize: 14,
    fontWeight: 700,
    color: "rgba(255,255,255,0.6)",
    letterSpacing: "0.05em",
  },
  timerBig: {
    fontSize: 32,
    fontWeight: 800,
    color: "#fff",
    letterSpacing: "0.04em",
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1.1,
    marginTop: 4,
  },
  feeLive: {
    fontSize: 26,
    fontWeight: 800,
    color: "#f5a623",
    lineHeight: 1,
  },
  nextBlock: {
    fontSize: 10,
    color: "rgba(255,255,255,0.3)",
  },
  freeIcon: { fontSize: 28, marginTop: 8 },
  freeLabel: {
    fontSize: 20,
    fontWeight: 700,
    color: "#4ade80",
  },
  actionHint: {
    fontSize: 10,
    color: "rgba(255,255,255,0.25)",
    marginTop: "auto",
    paddingTop: 8,
  },

  warningBanner: {
    position: "relative",
    zIndex: 1,
    background: "rgba(255,40,40,0.08)",
    borderTop: "1px solid rgba(255,60,60,0.25)",
    borderBottom: "1px solid rgba(255,60,60,0.15)",
    padding: "8px 20px",
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  warningIcon: { fontSize: 16, flexShrink: 0 },
  warningText: {
    fontSize: 11,
    color: "rgba(255,200,200,0.75)",
    lineHeight: 1.5,
    letterSpacing: "0.02em",
  },
  footer: {
    position: "relative",
    zIndex: 1,
    textAlign: "center",
    fontSize: 11,
    color: "rgba(255,255,255,0.2)",
    padding: "10px 0",
    borderTop: "1px solid rgba(255,255,255,0.05)",
    letterSpacing: "0.06em",
  },

  // ---- モーダル ----
  overlay: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.75)",
    backdropFilter: "blur(6px)",
    zIndex: 100,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  modalBox: {
    background: "#12121f",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 20,
    padding: "32px 28px",
    width: "90%",
    maxWidth: 400,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 12,
    boxShadow: "0 40px 80px rgba(0,0,0,0.6)",
  },
  modalIcon: { fontSize: 44 },
  modalTitle: {
    fontSize: 18,
    fontWeight: 700,
    textAlign: "center",
    lineHeight: 1.4,
  },
  modalSub: {
    fontSize: 13,
    color: "rgba(255,255,255,0.45)",
    textAlign: "center",
  },
  modalBtns: {
    display: "flex",
    gap: 10,
    width: "100%",
    marginTop: 8,
  },
  btnCancel: {
    flex: 1,
    padding: "14px 0",
    background: "rgba(255,255,255,0.07)",
    color: "rgba(255,255,255,0.5)",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 10,
    fontSize: 14,
    fontWeight: 600,
    cursor: "pointer",
  },
  btnConfirm: {
    flex: 2,
    padding: "14px 0",
    background: "#4ade80",
    color: "#07070f",
    border: "none",
    borderRadius: 10,
    fontSize: 15,
    fontWeight: 800,
    cursor: "pointer",
  },
  btnEnd: {
    flex: 2,
    padding: "14px 0",
    background: "#f5a623",
    color: "#07070f",
    border: "none",
    borderRadius: 10,
    fontSize: 14,
    fontWeight: 800,
    cursor: "pointer",
  },

  endSummary: {
    width: "100%",
    background: "rgba(255,255,255,0.05)",
    borderRadius: 10,
    padding: "14px 18px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  endRow: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: 14,
    color: "rgba(255,255,255,0.7)",
  },
  endFee: {
    fontSize: 22,
    fontWeight: 800,
    color: "#f5a623",
  },

  // receipt
  receipt: {
    width: "100%",
    background: "#fff",
    color: "#111",
    borderRadius: 12,
    padding: "18px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },
  receiptDesk: {
    fontSize: 13,
    fontWeight: 700,
    color: "#555",
    textAlign: "center",
    marginBottom: 2,
  },
  receiptDash: {
    borderTop: "1px dashed #ccc",
    margin: "2px 0",
  },
  receiptRow: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: 13,
    color: "#444",
  },
  receiptTotal: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    fontSize: 15,
    fontWeight: 700,
    color: "#111",
  },
  receiptAmt: {
    fontSize: 30,
    fontWeight: 900,
    color: "#111",
  },

  paypayBox: {
    width: "100%",
    background: "rgba(255,50,50,0.1)",
    border: "1px solid rgba(255,80,80,0.3)",
    borderRadius: 12,
    padding: "14px 18px",
    textAlign: "center",
  },
  paypayLabel: {
    fontSize: 12,
    color: "#ff7070",
    fontWeight: 700,
    marginBottom: 4,
    letterSpacing: "0.05em",
  },
  paypayAmt: {
    fontSize: 34,
    fontWeight: 900,
    color: "#fff",
    lineHeight: 1,
    marginBottom: 6,
  },
  paypayNote: {
    fontSize: 12,
    color: "rgba(255,255,255,0.5)",
    lineHeight: 1.6,
  },

  btnPaid: {
    width: "100%",
    padding: "22px 0",
    background: "linear-gradient(135deg, #4ade80, #22c55e)",
    color: "#07070f",
    border: "none",
    borderRadius: 16,
    fontSize: 20,
    fontWeight: 900,
    cursor: "pointer",
    letterSpacing: "0.04em",
    boxShadow: "0 0 32px rgba(74,222,128,0.45), 0 4px 16px rgba(0,0,0,0.4)",
    animation: "pulse 1.8s ease-in-out infinite",
  },
  paidNote: {
    fontSize: 10,
    color: "rgba(255,255,255,0.25)",
    textAlign: "center",
    marginTop: -4,
  },

  cameraBox: {
    width: "100%",
    background: "rgba(100,180,255,0.07)",
    border: "1px solid rgba(100,180,255,0.25)",
    borderRadius: 12,
    padding: "14px 18px",
  },
  cameraTitle: {
    fontSize: 13,
    fontWeight: 700,
    color: "#7ecfff",
    marginBottom: 10,
    letterSpacing: "0.03em",
  },
  cameraSteps: {
    display: "flex",
    flexDirection: "column",
    gap: 7,
    marginBottom: 10,
  },
  cameraStep: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    fontSize: 13,
    color: "rgba(255,255,255,0.75)",
  },
  cameraNum: {
    background: "#7ecfff",
    color: "#07070f",
    borderRadius: "50%",
    width: 20,
    height: 20,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 11,
    fontWeight: 800,
    flexShrink: 0,
  },
  cameraWarn: {
    fontSize: 10,
    color: "rgba(255,255,255,0.3)",
    textAlign: "center",
  },
};
