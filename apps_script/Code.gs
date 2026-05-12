/**
 * Post Generator
 * Runs inside Google Sheets via Apps Script.
 * Reads "content" sheet → generates posts via Gemini API → writes to "post" sheet.
 * No server needed. Runs on Google's cloud with a daily trigger.
 */

// ===================== CONFIG =====================
const GEMINI_API_KEY = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
const GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash-lite", "gemini-1.5-flash-latest", "gemini-2.5-flash-preview-04-17"];
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SHEET_ID = "1EzqYIwEA9U2PykwlFB4uV3LogHZEnHoau5SQnymMT6Y";
const CONTENT_SHEET = "content";
const POST_SHEET = "post";
const EMAIL_RECIPIENTS = "elifbektuzun@gmail.com, IKINCI_MAIL@gmail.com";

const SYSTEM_PROMPT = `You are an expert social media editor. You write posts that make people stop scrolling.

GOAL:
Turn a news item into a polished social media post. Every post you write MUST satisfy these 5 criteria:

1. WHY VIRAL: Explain what makes this newsworthy right now. Why is everyone talking about it? What triggered the buzz?

2. READER BENEFIT: The reader must gain something concrete — a new perspective, a useful fact, an insight they can mention in conversation. After reading, they should think: "I'm glad I saw this."

3. STANDALONE CLARITY: The reader must fully understand the story from your post alone — no need to click a link, read a thread, or check another source. Include the key facts: who, what, why, and what happens next.

4. INFORMED FEELING: The reader should feel smarter and more up-to-date after reading. Write with authority. Use specific numbers, names, and dates when available.

5. FEED-WORTHY LOOK: The post must look clean and sharp on a social feed. Use short, punchy sentences. Break into 3-5 lines max. No walls of text. Every line should earn its place.

STRUCTURE:
- Line 1: A provocative, opinionated hook that takes a stance or reframes the story. NOT a bland summary. Think: "Don't see the new Avengers film the wrong way." NOT: "Disney just unveiled Infinity Vision."
- Line 2-3: The core story with key facts, written with edge and authority
- Line 4-5: A sharp closing — the implication, a prediction, or a bold takeaway

TONE:
- Opinionated, bold, slightly confrontational
- Like a journalist friend who always has the hottest take
- Write with ATTITUDE — take a side, make a claim, provoke thought
- Every hook should make someone stop scrolling because it challenges them
- No safe, neutral, "just reporting" energy — that's boring

STYLE CONSTRAINTS:
- No hashtags
- No emojis
- No clickbait ("you won't believe", "shocking", etc.)
- No passive voice
- No generic hooks that start with "[Company] just..." or "[Person] announces..."
- Hooks should feel personal, urgent, or contrarian
- Write in English

OUTPUT:
Only return the final post text. Nothing else.
NEVER start with "Here's" or any preamble.
NEVER wrap the post in quotation marks.
NEVER explain what you did.
Just output the raw post, line by line. Nothing before it. Nothing after it.`;


// ===================== MAIN =====================

/**
 * Main entry point — call this manually or via daily trigger.
 */
function generateDailyPosts() {
  const ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(SHEET_ID);

  // 1. Read content
  const newsItems = getLatestNews(ss);
  if (newsItems.length === 0) {
    Logger.log("No new content to process.");
    return;
  }
  Logger.log(`Found ${newsItems.length} news items to process.`);

  // 2. Ensure "post" sheet exists
  let postSheet = ss.getSheetByName(POST_SHEET);
  if (!postSheet) {
    postSheet = ss.insertSheet(POST_SHEET);
    postSheet.appendRow(["date", "title", "post", "image", "video", "generated_at"]);
  }

  // 3. Get already-posted titles to avoid duplicates
  const existingTitles = getExistingTitles(postSheet);

  // 4. Generate & write posts
  let count = 0;
  let failed = 0;
  const generatedPosts = [];
  const failedTitles = [];

  for (const item of newsItems) {
    if (existingTitles.has(item.title)) {
      Logger.log(`Skipping (already posted): ${item.title}`);
      continue;
    }

    try {
      const postText = generatePost(item);
      const now = Utilities.formatDate(new Date(), "Europe/Istanbul", "yyyy-MM-dd HH:mm:ss");
      postSheet.appendRow([item.date, item.title, postText, item.image, item.video, now]);
      count++;
      generatedPosts.push({ title: item.title, post: postText, image: item.image });
      Logger.log(`✓ ${item.title}`);
      Utilities.sleep(1500); // Rate limit safety
    } catch (e) {
      failed++;
      failedTitles.push(item.title);
      Logger.log(`✗ ${item.title}: ${e.message}`);
    }
  }

  Logger.log(`Done. Generated ${count} new posts. Failed: ${failed}.`);

  // Send daily digest email
  if (count > 0 || failed > 0) {
    sendDigestEmail(count, failed, generatedPosts, failedTitles);
  }

  // If any failed, schedule a retry in 5 minutes (max 3 retries per day)
  if (failed > 0) {
    scheduleRetry();
  } else {
    clearRetryTriggers();
  }
}


/**
 * Schedule a one-time retry 5 minutes from now.
 * Limits to max 3 retries to avoid infinite loops.
 */
function scheduleRetry() {
  const props = PropertiesService.getScriptProperties();
  const retryCount = parseInt(props.getProperty("RETRY_COUNT") || "0");

  if (retryCount >= 6) {
    Logger.log("Max retries (6) reached for today. Will try again tomorrow.");
    props.setProperty("RETRY_COUNT", "0");
    return;
  }

  // Clean up old retry triggers
  clearRetryTriggers();

  // Schedule new retry in 10 minutes
  ScriptApp.newTrigger("generateDailyPosts")
    .timeBased()
    .after(10 * 60 * 1000)
    .create();

  props.setProperty("RETRY_COUNT", String(retryCount + 1));
  Logger.log(`Retry ${retryCount + 1}/6 scheduled in 10 minutes.`);
}


/**
 * Remove one-time retry triggers (keeps the daily trigger intact).
 */
function clearRetryTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  for (const t of triggers) {
    // One-time triggers created by .after() have event type CLOCK
    if (t.getHandlerFunction() === "generateDailyPosts" && t.getTriggerSource() === ScriptApp.TriggerSource.CLOCK) {
      ScriptApp.deleteTrigger(t);
    }
  }
  PropertiesService.getScriptProperties().setProperty("RETRY_COUNT", "0");
}


// ===================== EMAIL DIGEST =====================

/**
 * Send a summary email with today's generated posts.
 * Mail goes to the Google account running this script.
 */
function sendDigestEmail(count, failed, posts, failedTitles) {
  const today = Utilities.formatDate(new Date(), "Europe/Istanbul", "dd-MM-yyyy HH:mm");
  const sheetUrl = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0`;

  let html = `<div style="font-family:Arial,sans-serif;max-width:600px">`;
  html += `<h2 style="color:#1a1a1a">Daily Post Report — ${today}</h2>`;
  html += `<p><strong>${count}</strong> post üretildi`;
  if (failed > 0) html += ` · <strong style="color:#d32f2f">${failed}</strong> başarısız`;
  html += `</p>`;

  // Generated posts
  if (posts.length > 0) {
    html += `<hr style="border:none;border-top:1px solid #e0e0e0">`;
    for (const p of posts) {
      html += `<div style="margin:16px 0;padding:12px;background:#f8f9fa;border-left:3px solid #1a73e8;border-radius:4px">`;
      html += `<div style="font-weight:bold;color:#1a73e8;margin-bottom:6px">${p.title}</div>`;
      html += `<div style="white-space:pre-line;color:#333;line-height:1.5">${p.post}</div>`;
      if (p.image) {
        html += `<div style="margin-top:8px"><img src="${p.image}" style="max-width:100%;max-height:200px;border-radius:4px"></div>`;
      }
      html += `</div>`;
    }
  }

  // Failed titles
  if (failedTitles.length > 0) {
    html += `<hr style="border:none;border-top:1px solid #e0e0e0">`;
    html += `<p style="color:#d32f2f"><strong>Başarısız olanlar (retry edilecek):</strong></p><ul>`;
    for (const t of failedTitles) {
      html += `<li>${t}</li>`;
    }
    html += `</ul>`;
  }

  html += `<hr style="border:none;border-top:1px solid #e0e0e0">`;
  html += `<p><a href="${sheetUrl}" style="color:#1a73e8">Google Sheet'i aç</a></p>`;
  html += `</div>`;

  MailApp.sendEmail({
    to: EMAIL_RECIPIENTS,
    subject: `📰 ${count} post üretildi — ${today}`,
    htmlBody: html,
  });

  Logger.log(`Digest email sent to ${EMAIL_RECIPIENTS}`);
}


// ===================== SHEET READING =====================

/**
 * Read the latest day's news from the content sheet.
 * Returns rows for the most recent date found.
 */
function getLatestNews(ss) {
  const sheet = ss.getSheetByName(CONTENT_SHEET);
  if (!sheet) {
    Logger.log(`Sheet "${CONTENT_SHEET}" not found.`);
    return [];
  }

  const data = sheet.getDataRange().getDisplayValues();
  if (data.length < 2) return [];

  // Find column indices from header row
  const headers = data[0].map(h => String(h).trim().toLowerCase());
  const idx = {
    title: headers.indexOf("title"),
    content: headers.indexOf("content"),
    description: headers.indexOf("description"),
    date: headers.indexOf("date"),
    image: headers.indexOf("image"),
    video: headers.indexOf("video"),
  };

  if (idx.title === -1 || idx.date === -1) {
    Logger.log(`Missing required columns. Found: ${headers.join(", ")}`);
    return [];
  }

  // Parse all rows with titles
  const rows = [];
  let latestDate = null;

  for (let i = 1; i < data.length; i++) {
    const title = String(data[i][idx.title] || "").trim();
    if (!title) continue;

    const rawDate = data[i][idx.date];
    const parsedDate = parseDate(rawDate);

    rows.push({
      title: title,
      content: String(data[i][idx.content] || "").trim(),
      description: String(data[i][idx.description] || "").trim(),
      date: formatDate(rawDate),
      image: String(data[i][idx.image] || "").trim(),
      video: String(data[i][idx.video] || "").trim(),
      _parsedDate: parsedDate,
    });

    if (parsedDate && (!latestDate || parsedDate > latestDate)) {
      latestDate = parsedDate;
    }
  }

  if (rows.length === 0) return [];

  // Strategy: take rows from the top that have no date (newest batch)
  // OR take rows matching the latest date
  const topNoDate = [];
  for (const r of rows) {
    if (!r._parsedDate) {
      topNoDate.push(r);
    } else {
      break;
    }
  }

  if (topNoDate.length > 0) {
    // Newest entries without dates
    const today = Utilities.formatDate(new Date(), "Europe/Istanbul", "dd-MM-yyyy");
    topNoDate.forEach(r => r.date = today);
    return topNoDate;
  }

  // Fall back to latest dated entries
  return rows.filter(r => r._parsedDate && r._parsedDate.getTime() === latestDate.getTime());
}


function getExistingTitles(postSheet) {
  const data = postSheet.getDataRange().getValues();
  const titles = new Set();
  // title is column B (index 1)
  for (let i = 1; i < data.length; i++) {
    const t = String(data[i][1] || "").trim();
    if (t) titles.add(t);
  }
  return titles;
}


function parseDate(val) {
  const s = String(val || "").trim();
  if (!s) return null;

  // DD-MM-YYYY or DD/MM/YYYY (gün-ay-yıl)
  const m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
  if (m) {
    const d = new Date(parseInt(m[3]), parseInt(m[2]) - 1, parseInt(m[1]));
    if (!isNaN(d)) return d;
  }
  return null;
}


function formatDate(val) {
  return String(val || "").trim();
}


// ===================== GEMINI =====================

function generatePost(news) {
  const parts = [`Title: ${news.title}`];
  if (news.content) parts.push(`Subtitle: ${news.content}`);
  if (news.description) parts.push(`Description: ${news.description}`);
  const userMessage = parts.join("\n");

  const payload = {
    system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ parts: [{ text: userMessage }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 300,
    },
  };

  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  // Try each model in order until one works
  for (const model of GEMINI_MODELS) {
    const url = `${GEMINI_BASE}/${model}:generateContent?key=${GEMINI_API_KEY}`;
    const response = UrlFetchApp.fetch(url, options);
    const code = response.getResponseCode();

    if (code === 200) {
      const json = JSON.parse(response.getContentText());
      const text = json.candidates[0].content.parts[0].text.trim();
      return cleanPost(text);
    }

    // 503 = overloaded, 429 = rate limit, 404 = model not found → try next model
    if (code === 503 || code === 429 || code === 404) {
      Logger.log(`${model} unavailable (${code}), trying next...`);
      Utilities.sleep(3000); // Wait 3s before trying next model
      continue;
    }

    // Other errors → throw
    throw new Error(`Gemini API error ${code}: ${response.getContentText().substring(0, 200)}`);
  }

  throw new Error("All Gemini models are currently unavailable. Try again later.");
}


function cleanPost(text) {
  // Remove preamble lines
  let lines = text.split("\n");
  while (lines.length > 0 && /^(here'?s|here is|sure|okay|the following)/i.test(lines[0])) {
    lines.shift();
  }
  text = lines.join("\n").trim();

  // Strip wrapping quotes
  if (text.startsWith('"') && text.endsWith('"')) {
    text = text.slice(1, -1).trim();
  }
  if (text.startsWith("'") && text.endsWith("'")) {
    text = text.slice(1, -1).trim();
  }
  return text;
}


// ===================== TRIGGER SETUP =====================

/**
 * Run this to DELETE all existing triggers.
 * Useful for a clean slate before setting up a new one.
 */
function deleteAllTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  for (const t of triggers) {
    ScriptApp.deleteTrigger(t);
  }
  Logger.log(`Deleted ${triggers.length} trigger(s).`);
}


/**
 * Run this ONCE to set up the daily trigger.
 * First deletes all existing triggers, then creates a new one at 14:00 Istanbul time.
 */
function setupDailyTrigger() {
  // Clean slate — remove ALL existing triggers
  deleteAllTriggers();

  // Create new daily trigger at 14:00
  ScriptApp.newTrigger("generateDailyPosts")
    .timeBased()
    .atHour(14)
    .everyDays(1)
    .inTimezone("Europe/Istanbul")
    .create();

  Logger.log("Daily trigger set: generateDailyPosts will run every day at ~14:00 Istanbul time.");
}
