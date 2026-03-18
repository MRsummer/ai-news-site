const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');
const RSSParser = require('rss-parser');
const cron = require('node-cron');
const path = require('path');

const app = express();
const parser = new RSSParser();
const PORT = process.env.PORT || 3000;

// 新闻缓存
let newsCache = [];
let lastUpdated = null;

// ============ 新闻源配置 ============
const RSS_SOURCES = [
  {
    name: 'MIT Technology Review AI',
    url: 'https://www.technologyreview.com/feed/',
    category: '前沿研究',
    icon: '🔬'
  },
  {
    name: 'The Verge AI',
    url: 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
    category: 'AI 产品',
    icon: '🤖'
  },
  {
    name: 'TechCrunch AI',
    url: 'https://techcrunch.com/category/artificial-intelligence/feed/',
    category: '行业动态',
    icon: '💼'
  },
  {
    name: 'Ars Technica AI',
    url: 'https://feeds.arstechnica.com/arstechnica/technology-lab',
    category: '技术深度',
    icon: '⚙️'
  },
  {
    name: 'VentureBeat AI',
    url: 'https://venturebeat.com/category/ai/feed/',
    category: '商业应用',
    icon: '📊'
  },
  {
    name: 'Wired AI',
    url: 'https://www.wired.com/feed/tag/ai/latest/rss',
    category: '科技文化',
    icon: '🌐'
  }
];

// ============ 抓取 RSS 新闻 ============
async function fetchRSSNews(source) {
  try {
    const feed = await parser.parseURL(source.url);
    return feed.items.slice(0, 10).map(item => ({
      title: item.title || 'No Title',
      link: item.link || '#',
      description: cleanHTML(item.contentSnippet || item.content || item.summary || ''),
      pubDate: item.pubDate ? new Date(item.pubDate) : new Date(),
      source: source.name,
      category: source.category,
      icon: source.icon,
      image: extractImage(item)
    }));
  } catch (err) {
    console.error(`[RSS Error] ${source.name}: ${err.message}`);
    return [];
  }
}

// ============ 清理 HTML ============
function cleanHTML(text) {
  if (!text) return '';
  const $ = cheerio.load(`<div>${text}</div>`);
  let clean = $('div').text().trim();
  return clean.length > 200 ? clean.substring(0, 200) + '...' : clean;
}

// ============ 提取图片 ============
function extractImage(item) {
  if (item.enclosure && item.enclosure.url) return item.enclosure.url;
  if (item['media:content'] && item['media:content']['$'] && item['media:content']['$'].url) {
    return item['media:content']['$'].url;
  }
  if (item.content) {
    const $ = cheerio.load(item.content);
    const img = $('img').first().attr('src');
    if (img) return img;
  }
  return null;
}

// ============ 抓取所有新闻 ============
async function fetchAllNews() {
  console.log(`[${new Date().toISOString()}] 开始抓取新闻...`);
  
  const promises = RSS_SOURCES.map(source => fetchRSSNews(source));
  const results = await Promise.all(promises);
  
  let allNews = results.flat();
  
  // 按时间排序（最新在前）
  allNews.sort((a, b) => b.pubDate - a.pubDate);
  
  // 去重（按标题）
  const seen = new Set();
  allNews = allNews.filter(item => {
    if (seen.has(item.title)) return false;
    seen.add(item.title);
    return true;
  });
  
  newsCache = allNews;
  lastUpdated = new Date();
  
  console.log(`[${new Date().toISOString()}] 抓取完成，共 ${newsCache.length} 条新闻`);
}

// ============ 静态文件 ============
app.use(express.static(path.join(__dirname, 'public')));

// ============ API 路由 ============
app.get('/api/news', (req, res) => {
  const { category, page = 1, limit = 20, search } = req.query;
  
  let filtered = [...newsCache];
  
  // 分类过滤
  if (category && category !== 'all') {
    filtered = filtered.filter(n => n.category === category);
  }
  
  // 搜索过滤
  if (search) {
    const keyword = search.toLowerCase();
    filtered = filtered.filter(n => 
      n.title.toLowerCase().includes(keyword) || 
      n.description.toLowerCase().includes(keyword)
    );
  }
  
  // 分页
  const start = (page - 1) * limit;
  const paged = filtered.slice(start, start + parseInt(limit));
  
  res.json({
    total: filtered.length,
    page: parseInt(page),
    limit: parseInt(limit),
    lastUpdated: lastUpdated,
    categories: [...new Set(newsCache.map(n => n.category))],
    news: paged
  });
});

// 手动刷新
app.post('/api/refresh', async (req, res) => {
  await fetchAllNews();
  res.json({ success: true, count: newsCache.length, lastUpdated });
});

// 健康检查
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', newsCount: newsCache.length, lastUpdated });
});

// ============ 定时任务：每30分钟刷新 ============
cron.schedule('*/30 * * * *', () => {
  fetchAllNews();
});

// ============ 启动服务 ============
app.listen(PORT, async () => {
  console.log(`🚀 AI News Server running on port ${PORT}`);
  await fetchAllNews();
});
