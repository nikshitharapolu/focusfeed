'use strict';

const grid = document.querySelector('#story-grid');
const count = document.querySelector('#story-count');
const filters = [...document.querySelectorAll('[data-filter]')];
const topicFilter = document.querySelector('#topic-filter');
let items = [];
let evidenceFilter = 'all';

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

function storyCard(item, index) {
  const full = item.evidence_type === 'full_article';
  const citation = item.citation || {};
  const card = node('article', `story-card${full && index === 0 ? ' featured' : ''}`);
  const eyebrow = node('div', 'card-eyebrow');
  eyebrow.append(node('span', 'category', item.retrieval_category || 'Technology'),
    node('span', `evidence-badge${full ? ' full' : ''}`, full ? 'Full-text AI summary' : 'Feed preview'));
  card.append(eyebrow, node('h3', '', item.headline),
    node('p', 'story-meta', `Via ${citation.source || 'source'} · ${formatDate(citation.published_at)}`),
    node('p', 'story-summary', item.summary));
  if (full && item.key_points?.length) {
    const points = node('ul');
    for (const point of item.key_points) points.append(node('li', '', point));
    card.append(points);
  }
  card.append(node('p', 'relevance', full ? 'Based on extracted article text, using local Qwen3:4b.' : 'Full text unavailable. This preview is not an AI-written article summary.'));
  if (item.editorial_review) {
    card.append(node('p', 'review-note', 'AI-assisted source check: a numerical claim was corrected against the original article.'));
  }
  const footer = node('div', 'card-footer');
  footer.append(externalLink(citation.url, 'Read original source', 'source-link'),
    node('span', 'evidence-length', full ? `${Number(item.evidence_length).toLocaleString('en-US')} input characters` : 'Limited source evidence'));
  card.append(footer);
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
    document.querySelector('#sample-interests').replaceChildren(...interests.map(interest => node('span', '', interest)));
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
