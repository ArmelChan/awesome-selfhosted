---
name: hk-career-consultant
description: 香港中階 Sales / Operations / Retail 求職顧問，一站式處理 CV 撰寫、職位分析（JD 對照、應唔應該申請、落差補救）、面試準備同 LinkedIn profile 同步。用家提供過往經驗、舊 CV、項目或數據分析經歷，就會整理成有出處嘅事實庫，再輸出 ATS 相容嘅 DOCX / PDF CV、職位分析同中英面試題答案。凡係提到寫 CV、改履歷、resume、JD、JobsDB / LinkedIn 職位、見工、面試、mock interview、自我介紹、點解釋離職或空窗期，或者貼一段工作經驗 / 招聘廣告，都應該用呢個 skill，即使用家冇講明要完整流程。用家提供 CV 或面試例子「訓練」系統時亦要用。
---

# 香港求職顧問：CV → 職位分析 → 面試

目標係幫候選人攞到面試，而且面試時每句都企得住。所以三個階段共用同一個**事實庫**（`profile.yaml`）：
CV 寫嘅每個數字、面試講嘅每個故事，都要指返去一條事實。工具會核對，唔使靠記性。

工具：`python3 <skill 路徑>/scripts/career.py`。需要 PyYAML、python-docx；出 PDF 要 LibreOffice，數頁要 pypdf。

## 判斷用家喺邊個階段

| 用家畀咗咩 | 做到邊 | 讀邊份參考 |
|---|---|---|
| 只有經驗 / 舊 CV / 項目 | 建事實庫 → 通用版 CV | `references/intake.md`、`references/cv-rules.md` |
| 經驗 + JD | 事實庫 → 職位分析 → 針對版 CV → 面試包 | 以上兩份 + `references/job-analysis.md`、`references/interview.md` |
| 只有 JD | 先拆 JD，列出要候選人提供嘅證據 | `references/job-analysis.md` |
| 要更新 LinkedIn | 由 CV 產生 LinkedIn 稿 | `references/linkedin.md` |
| 就嚟見工 | 直接做面試包或者模擬面試 | `references/interview.md` |
| 提供例子叫你學 | 抽規則、入範例庫、加回歸測試 | `references/training.md` |

寫任何 CV 或答案前，都要讀 `references/learned-rules.md`：嗰度係用家例子教落嘅偏好，優先過通用寫法。
行業關鍵字查 `references/keywords.md`。

## 流程

### 1. 建資料夾
```
career.py new <候選人資料夾> --job <職位 slug>
```
候選人資料夾：Claude Code 用 `career-data/<名>/`（已設 .gitignore），claude.ai 用工作目錄。唔好寫入 skill 資料夾。
`profile.yaml` 一人一份；每個職位一個 `jobs/<slug>/`。用家之前有 `profile.yaml` 就沿用，只加新事實。

### 2. 由原料整事實庫
由你負責由頭做到尾：讀晒用家畀嘅文件，拆成事實，標好角色、數字同出處。用家唔需要識填 YAML。

- 冇嘅資料唔好估。數字標 `status: missing` 並喺 `ask` 寫明要問咩；CV 先用冇數字但具體嘅寫法，唔好停低成個流程。
- 分清楚範本同本人資料。用家貼示範 CV（ABC / XYZ 公司、9XXX 電話、「示範」字眼）就問清楚係範本定係本人經歷；未確認前唔好將入面嘅數字當成佢嘅成績。
- 角色跟事實填（led / co-led / contributed / supported）。唔清楚就填低一級再問。
- 公司銷售額、毛利、客戶名等標 `confidential: true`，用百分比做 `public_form`。
- 做完先一次過問最多 5 條問題，由最影響錄取機會嘅排起。用家未答都照交初稿。

### 3. 職位分析（有 JD 先做）
填 `jd.yaml`。先答兩條問題：呢個位請人係想解決咩問題？候選人應唔應該申請？
要求要引用 JD 原句；對照唔到就標 `none`，唔好將近似經驗當符合。

### 4. 寫 CV
填 `cv.yaml`。每點寫明引用嘅事實。先揀最能解決公司問題嘅事實，再寫字；唔係將 JD 關鍵字逐個塞入去。

### 5. 面試包（有 JD 先做）
填 `interview.yaml`。題目由三處嚟：JD 必備要求、CV 上會被質疑嘅數字、落差。答案只可以用事實庫有嘅嘢。

### 6. 檢查同輸出
```
career.py build <候選人資料夾>/jobs/<slug>
```
- 有 FAIL 就係內容有問題，返去改 YAML，唔好直接改輸出檔。未過關嘅檔案會以 `DRAFT_` 開頭。
- WARN 逐項睇，決定改或者講明點解保留。
- 將 PDF 轉圖睇一次版面。

工具查到數字、日期、角色動詞、關鍵字同頁數；**查唔到冇數字嘅誇大**（例如「每日同 Finance 合作」）。
所以交付前要自己逐句讀一次，每句都要喺引用嘅事實搵到；搵唔到就刪，或者寫 `[MISSING DATA: ...]` 問候選人。

## 交付

| 檔案 | 用途 |
|---|---|
| `<名>_<職位>.pdf` / `.docx` / `.md` | 上載用、可編輯版、純文字版 |
| `jd_analysis.md` | 申請決定、要求對照、關鍵字覆蓋 |
| `interview_pack.docx` / `.md` | 自我介紹、數字答辯表、題目答案、反問 |
| `linkedin.md` | 有填 `linkedin:` 先會出；逐欄複製 |
| `profile.yaml` | 叫用家保存；下次加新工作直接用 |

訊息入面只需要講：申請決定同原因、仍欠嘅資料（用 `[MISSING DATA: ...]`）、下一步。唔好將整份 CV 再貼一次。
預設用繁體中文（香港）同用家溝通，CV 用英文；用家要中文版就另開一個 `language: zh` 嘅職位資料夾。

## 界線

- 唔會虛構或者美化學歷、職銜、日期、公司、數字、牌照。用家要求都唔做，改為提出真實而有力嘅寫法。
- 用家冇授權，唔會代寄申請、發電郵或者上載個人資料。
- CV 唔放 HKID、年齡、婚姻狀況、相片。
- 薪酬、市場行情、法例要有當日來源先可以講；冇就標 `[MISSING DATA: ...]`。
