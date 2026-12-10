'use strict';

const grid = document.querySelector('#story-grid');
const count = document.querySelector('#story-count');
const filters = [...document.querySelectorAll('[data-filter]')];
const topicFilter = document.querySelector('#topic-filter');
let items = [];
let evidenceFilter = 'all';
const topicStyles = {
  'AI & tech': { key: 'tech', illustration: 'assets/topic-tech.svg' },
  'Stock market': { key: 'markets', illustration: 'assets/topic-markets.svg' },
  'Anime': { key: 'anime', illustration: 'assets/topic-anime.svg' },
  'Cooking recipes': { key: 'cooking', illustration: 'assets/topic-cooking.svg' }
};

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function externalLink(url, label, className) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return node('span', className, label);
    const link = node('a', className, label);
    link.href = parsed.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  } catch {
    return node('span', className, label);
  }
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  }).format(date);
}

function compactPreview(text, maximum = 185) {
  if (text.length <= maximum) return text;
  const shortened = text.slice(0, maximum);
  return `${shortened.slice(0, shortened.lastIndexOf(' '))}…`;
}

function storyCover(item, topic, index) {
  const cover = node('div', 'story-cover');
  const illustration = node('img', 'cover-art');
  illustration.src = topic.illustration;
  illustration.alt = '';
  illustration.setAttribute('aria-hidden', 'true');
  illustration.width = 960;
  illustration.height = 540;
  cover.append(illustration);
  const credit = node('span', 'cover-credit', 'Topic illustration');
  const media = item.image;
  if (media && /^assets\/[a-z0-9-]+\.(webp|jpg|png)$/.test(media.path)) {
    const photo = node('img', 'cover-photo');
    photo.src = media.path;
    photo.alt = media.alt || '';
    photo.loading = index < 2 ? 'eager' : 'lazy';
    photo.decoding = 'async';
    photo.width = 960;
    photo.height = 540;
    credit.textContent = `Image: ${media.credit}`;
    photo.addEventListener('error', () => {
      photo.remove();
      credit.textContent = 'Topic illustration';
    }, { once: true });
    cover.append(photo);
  }
  const category = node('span', 'cover-topic');
  const dot = node('span', 'topic-dot');
  dot.setAttribute('aria-hidden', 'true');
  category.append(dot, document.createTextNode(item.retrieval_category || 'Technology'));
  cover.append(category, credit);
  return cover;
}

function storyCard(item, index) {
  const full = item.evidence_type === 'full_article';
  const citation = item.citation || {};
  const topic = topicStyles[item.retrieval_category] || topicStyles['AI & tech'];
  const card = node('article', 'story-card');
  card.dataset.topic = topic.key;
  card.append(storyCover(item, topic, index));
  const body = node('div', 'story-body');
  const topline = node('div', 'story-topline');
  topline.append(node('span', `evidence-badge${full ? ' full' : ''}`, full ? 'Full-text AI summary' : 'Feed preview'));
  const source = citation.source?.startsWith('Bon Appétit') ? 'Bon Appétit' : citation.source || 'Source';
  const headline = node('h3', '', item.headline);
  headline.title = item.headline;
  const preview = compactPreview(item.summary || '');
  body.append(topline, node('p', 'story-meta', `${source} · ${formatDate(citation.published_at)}`),
    headline, node('p', 'story-summary', preview));
  const details = node('details', 'story-details');
  const toggle = node('summary');
  const toggleIcon = node('span', 'story-details-icon', '+');
  toggleIcon.setAttribute('aria-hidden', 'true');
  toggle.append(node('span', '', full ? 'Summary & evidence' : 'About this preview'), toggleIcon);
  details.append(toggle);
  const detailBody = node('div', 'story-detail-body');
  if (preview !== item.summary) detailBody.append(node('p', '', item.summary));
  if (full && item.key_points?.length) {
    const points = node('ul');
    for (const point of item.key_points) points.append(node('li', '', point));
    detailBody.append(points);
  }
  detailBody.append(node('p', 'relevance', full ? 'Based on extracted article text, using local Qwen3:4b.' : 'Full text unavailable. This preview is not an AI-written article summary.'));
  if (item.editorial_review) {
    detailBody.append(node('p', 'review-note', 'AI-assisted source check: a numerical claim was corrected against the original article.'));
  }
  details.append(detailBody);
  body.append(details);
  const footer = node('div', 'card-footer');
  footer.append(externalLink(citation.url, 'Read original source', 'source-link'),
    node('span', 'evidence-length', full ? `${Number(item.evidence_length).toLocaleString('en-US')} input characters` : 'Limited source evidence'));
  body.append(footer);
  card.append(body);
  return card;
}

function render(filter = 'all') {
  evidenceFilter = filter;
  const visible = items.filter(item =>
    (filter === 'all' || (filter === 'full') === (item.evidence_type === 'full_article')) &&
    (topicFilter.value === 'all' || item.retrieval_category === topicFilter.value));
  grid.classList.toggle('filtered', filter !== 'all' || topicFilter.value !== 'all');
  grid.replaceChildren(...visible.map(storyCard));
  if (!visible.length) grid.append(node('p', 'load-message', 'No stories match this filter in the saved sample.'));
  count.textContent = `${visible.length} ${visible.length === 1 ? 'story' : 'stories'}`;
  for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
}

for (const button of filters) button.addEventListener('click', () => render(button.dataset.filter));
topicFilter.addEventListener('change', () => render(evidenceFilter));

async function loadBriefing() {
  try {
    const response = await fetch('sample-briefing.json');
    if (!response.ok) throw new Error('Sample unavailable');
    const sample = await response.json();
    if (!Array.isArray(sample.briefing?.items)) throw new Error('Invalid sample');
    items = sample.briefing.items;
    const interests = sample.profile.interests;
    document.querySelector('#sample-interests').replaceChildren(...interests.map(interest => {
      const chip = node('span', 'interest-chip', interest);
      chip.dataset.topic = (topicStyles[interest] || topicStyles['AI & tech']).key;
      return chip;
    }));
    if (sample.profile.description) document.querySelector('#profile-description').textContent = sample.profile.description;
    for (const interest of interests) {
      const option = node('option', '', interest);
      option.value = interest;
      topicFilter.append(option);
    }
    const edition = document.querySelector('#edition-date');
    edition.textContent = formatDate(sample.briefing.generated_at);
    edition.dateTime = sample.briefing.generated_at;
    const metrics = sample.metrics;
    const fullCount = items.filter(item => item.evidence_type === 'full_article').length;
    const values = [metrics.collected_articles, items.length, `${fullCount} / ${items.length}`, `${metrics.pipeline_seconds.toFixed(1)}s`];
    document.querySelectorAll('#metrics strong').forEach((element, index) => { element.textContent = values[index]; });
    if (sample.measurement_note) document.querySelector('#measurement-note').textContent = sample.measurement_note;
    render();
  } catch {
    const message = node('p', 'load-message', 'The saved briefing could not load. Reload this page, or ');
    const raw = node('a', '', 'open the sample data');
    raw.href = 'sample-briefing.json';
    message.append(raw, document.createTextNode('.'));
    grid.replaceChildren(message);
    count.textContent = 'Sample unavailable';
    for (const button of filters) button.disabled = true;
    topicFilter.disabled = true;
  } finally {
    grid.setAttribute('aria-busy', 'false');
  }
}

loadBriefing();
