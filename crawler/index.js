import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { fetchAll } from "./fetch.js";

// Setup paths for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, "..", "data");
const CONFIG_FILE = path.join(__dirname, "config.json");

// Ensure data directory exists
fs.mkdirSync(DATA_DIR, { recursive: true });

// Term calculation helpers
function getPreviousTerm(year, term) {
  if (term === 1) {
    return { year: year - 1, term: 3 };
  } else {
    return { year, term: term - 1 };
  }
}

function getNextTerm(year, term) {
  if (term === 3) {
    return { year: year + 1, term: 1 };
  } else {
    return { year, term: term + 1 };
  }
}

// Load/save configuration for current semester tracking
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const data = fs.readFileSync(CONFIG_FILE, "utf8");
      return JSON.parse(data);
    }
  } catch (err) {
    console.log("無法載入配置，使用預設值");
  }
  // Default: start from semester 114-2
  return { currentYear: 114, currentTerm: 2 };
}

function saveConfig(year, term) {
  const config = { currentYear: year, currentTerm: term };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf8");
}

// Main function: automatically fetch courses for multiple semesters
async function fetchAllSemesters() {
  const config = loadConfig();
  let currentYear = config.currentYear;
  let currentTerm = config.currentTerm;
  
  console.log(`\n========== 當前學期設定：${currentYear}-${currentTerm} ==========`);
  
  // Keep advancing until a semester has no courses yet.
  // Results are cached so the same semester is not crawled twice.
  const fetched = new Map();
  while (true) {
    const next = getNextTerm(currentYear, currentTerm);
    const nextName = `${next.year}-${next.term}`;
    console.log(`\n檢查新學期 ${nextName} 是否可用...`);

    let result = null;
    try {
      result = await fetchAll(next.year, next.term);
    } catch (err) {
      console.log(`  → 檢查失敗: ${err.message}`);
    }

    if (!result?.courses?.length) {
      console.log(`✗ 新學期尚未開放，維持當前學期 ${currentYear}-${currentTerm}`);
      break;
    }

    console.log(`✓ 發現新學期！更新當前學期為 ${nextName}`);
    fetched.set(nextName, result);
    currentYear = next.year;
    currentTerm = next.term;
    saveConfig(currentYear, currentTerm);
  }
  
  // Collect 6 semesters counting back from current
  const termsToFetch = [];
  let y = currentYear;
  let t = currentTerm;
  
  for (let i = 0; i < 6; i++) {
    termsToFetch.push({ year: y, term: t });
    const prev = getPreviousTerm(y, t);
    y = prev.year;
    t = prev.term;
  }
  
  console.log(`\n========== 將抓取以下學期 ==========`);
  termsToFetch.forEach(({ year, term }) => {
    console.log(`  - ${year}-${term}`);
  });
  console.log(`==============================\n`);
  
  let successCount = 0;
  let skipCount = 0;

  for (const { year, term } of termsToFetch) {
    const semesterName = `${year}-${term}`;
    const outDir = path.join(DATA_DIR, semesterName);
    
    console.log(`\n[${semesterName}] 開始抓取...`);
    
    try {
      const { courses, denseMap } = fetched.get(semesterName) ?? await fetchAll(year, term);
      
      if (!courses || courses.length === 0) {
        console.log(`[${semesterName}] 沒有課程資料，跳過`);
        skipCount++;
      } else {
        // Create semester directory and save data
        fs.mkdirSync(outDir, { recursive: true });
        
        fs.writeFileSync(
          path.join(outDir, "courses.json"),
          JSON.stringify(courses, null, 2),
          "utf8"
        );
        
        fs.writeFileSync(
          path.join(outDir, "dense.json"),
          JSON.stringify(denseMap, null, 2),
          "utf8"
        );
        
        console.log(`[${semesterName}] ✓ 成功抓取 ${courses.length} 門課程`);
        console.log(`[${semesterName}] 儲存至: ${outDir}`);
        
        successCount++;
      }
    } catch (err) {
      console.error(`[${semesterName}] ✗ 錯誤: ${err.message}`);
      skipCount++;
    }
    
    // Rate limiting between requests
    await new Promise(r => setTimeout(r, 2000));
  }
  
  console.log(`\n========== 抓取完成 ==========`);
  console.log(`當前學期: ${currentYear}-${currentTerm}`);
  console.log(`成功: ${successCount} 個學期`);
  console.log(`跳過: ${skipCount} 個學期`);
  console.log(`資料儲存於: ${DATA_DIR}`);

  // Fail the workflow run instead of reporting success with no data
  if (successCount === 0) {
    throw new Error("所有學期都抓取失敗");
  }
}

(async () => {
  await fetchAllSemesters();
})().catch(err => {
  console.error(err);
  process.exit(1);
});

