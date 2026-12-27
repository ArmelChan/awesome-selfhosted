# CV 工作台

香港中階職位 CV 系統嘅網頁版：事實庫 → JD 對照 → 英文 CV、LinkedIn、面試包。
檢查規則同 [`hk-career-consultant`](../.claude/skills/hk-career-consultant/SKILL.md) skill 嘅 `career.py` 一樣，檔案格式互通。

## 啟動

最簡單：用瀏覽器開 `app/index.html`。唔使安裝、唔使上網。

想用本機網址：

```bash
cd app && npm install && npm run dev
```

開 <http://localhost:5173>。需要 Node 20 或以上。冇任何依賴套件，`npm install` 可以略過。

| 指令 | 用途 |
|---|---|
| `npm run dev` | 本機預覽，只限本機連線 |
| `npm test` | 規則對照、資料安全同 JD 拆解測試（需要 Python 同 PyYAML） |
| `npm run bundle` | 打包做單一檔案 `dist/cv-workbench.html`，可以傳去手機開 |
| `npm run demo` | 改完 `demo/*.yaml` 之後重新產生 `js/demo-data.js` |

## 放上 Vercel

線上版：<https://hk-cv-workbench.vercel.app>（虛構示範資料）。由指定 commit 手動部署，之後 push 唔會自動更新。

自己部署：喺 Vercel 匯入 repo，**Root Directory 揀 `app`**，其他設定唔使改。`vercel.json` 已經設好純靜態輸出、禁止對外連線同 `noindex`。
部署上去嘅只有程式同虛構示範資料。每個訪客嘅資料留喺佢自己嘅瀏覽器。

## 用法

1. **事實庫**：匯入自己嘅 `profile.yaml`，或者由空白開始。「待補清單」列晒 `[MISSING DATA]`、未核對數字、歸屬矛盾同空窗期，逐項填。
2. **JD 對照**：貼 JD 全文，即時分出匹配項、缺口項同應唔應該申請。自動判斷只係比對字眼，每項都可以自己改。複製 Prompt 去任何 AI，再將回覆貼返嚟，工具會重新對一次事實庫。
3. **預覽同匯出**：A4 即時預覽，切換通用版／針對版。黃色代表仲欠真實資料。「列印／存 PDF」喺瀏覽器揀「另存為 PDF」，並熄咗「頁首及頁尾」。

由 skill 出嘅檔案可以一次過匯入：`profile.yaml`、`jobs/<職位>/` 入面嘅 `cv.yaml`、`interview.yaml`、`jd.yaml`。

## 私隱

- 預設係虛構人物 Sam Demo。示範模式嘅修改唔會儲存。
- 匯入之後，資料只喺呢個瀏覽器嘅 `localStorage`（冇加密）。共用電腦請喺「資料設定」熄咗「記住喺呢個瀏覽器」。
- 頁面冇後端、冇分析工具。Content Security Policy 設咗 `connect-src 'none'`，瀏覽器會擋住對外請求。
- Prompt 唔會帶姓名、電話、電郵、LinkedIn、出處、未確認嘅事，同標咗機密嘅原數。公司名、職銜同非機密數字會帶，貼去 AI 前自己睇一次。
- `.gitignore` 擋住 `app/` 入面除 `demo/` 以外嘅 YAML。真實檔案都係放喺 repo 以外最穩陣。

## 限制

- 一次處理一份 JD。做下一份之前先匯出備份。
- `profile.yaml` 嘅註解會保留（對齊空格可能會變）；`cv.yaml`、`jd.yaml`、`interview.yaml` 嘅註解唔會。
- 「可出街」代表數字、日期、角色同格式對得返事實庫。冇數字嘅誇大要自己睇。
- 申請門檻（70%／50%）係起步值，未用實際申請結果校準。
- 網頁出 PDF 同純文字。要 `.docx`，匯出 YAML 再用 `career.py build`。

## 檔案

| 路徑 | 內容 |
|---|---|
| `js/core.js` | `career.py` 嘅規則移植；`tests/parity.test.js` 會兩邊同時跑再比對 |
| `js/draft.js` `js/match.js` | 待補清單、自動初稿、JD 拆解同 Prompt |
| `js/store.js` `js/ui.js` | 儲存、復原、介面 |
| `demo/` | 虛構示範資料 |
| `vendor/yaml.min.js` | [yaml](https://github.com/eemeli/yaml) 2.9.1，ISC 授權，用 esbuild 打包，原文見 `vendor/LICENSE-yaml.txt` |
