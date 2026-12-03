const state = { conversations: [], activeConversationId: null, currentRunId: null, currentArtifact: null, eventSource: null };
const $ = selector => document.querySelector(selector);
const PLACEHOLDER_EXAMPLES = [
  '例如：根据贵州茅台（600519）2024 年公开资料生成经营看板',
  '例如：预算 5000 元以内，帮我比较一台适合办公的笔记本'
];
let placeholderIndex = 0;

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || '请求失败');
  return data;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;' }[char]));
}

function markdownLite(value) {
  return escapeHtml(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/^- (.+)$/gm, '<span class="bullet">• $1</span>').replace(/\n\n/g, '<br /><br />').replace(/\n/g, '<br />');
}

function renderConversations() {
  const list = $('#conversationList');
  list.innerHTML = state.conversations.map(item => `<button class="conversation-item ${item.id === state.activeConversationId ? 'active' : ''}" data-id="${item.id}">${escapeHtml(item.title)}</button>`).join('');
  list.querySelectorAll('[data-id]').forEach(button => button.addEventListener('click', () => selectConversation(button.dataset.id)));
}

function renderMessages(conversation) {
  $('#conversationTitle').textContent = conversation.title;
  const container = $('#messages');
  container.innerHTML = conversation.messages.map(message => {
    const sources = (message.sources || []).map(source => `<span class="source-chip">⌕ ${escapeHtml(source.title)}</span>`).join('');
    return `<div class="message ${message.role}"><div class="message-avatar">${message.role === 'user' ? '你' : '✦'}</div><div class="message-bubble">${markdownLite(message.content)}${sources ? `<div class="sources">${sources}</div>` : ''}</div></div>`;
  }).join('');
  $('#hero').classList.toggle('hidden', conversation.messages.length > 1);
  container.scrollTop = container.scrollHeight;
}

function selectConversation(id) {
  const conversation = state.conversations.find(item => item.id === id);
  if (!conversation) return;
  state.activeConversationId = id;
  renderConversations();
  renderMessages(conversation);
  resetRunPanel();
}

function resetRunPanel() {
  if (state.eventSource) state.eventSource.close();
  $('#runEmpty').classList.remove('hidden');
  $('#runPanel').classList.add('hidden');
  $('#timeline').innerHTML = '';
  $('#artifactCard').classList.add('hidden');
  state.currentArtifact = null;
}

function addUserMessage(prompt) {
  const conversation = state.conversations.find(item => item.id === state.activeConversationId);
  conversation.messages.push({ role: 'user', content: prompt, sources: [] });
  renderMessages(conversation);
}

function addAssistantMessage(answer, sources = [], artifact = null) {
  const conversation = state.conversations.find(item => item.id === state.activeConversationId);
  conversation.messages.push({ role: 'assistant', content: answer, sources, artifact });
  renderMessages(conversation);
}

function showToast(text) {
  const toast = $('#toast');
  toast.textContent = text;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2600);
}

function startTimeline(steps) {
  $('#runEmpty').classList.add('hidden');
  $('#runPanel').classList.remove('hidden');
  $('#runStatus').textContent = 'RUNNING';
  $('#timeline').innerHTML = steps.map((step, index) => `<div class="timeline-item ${index === 0 ? 'current' : ''}" data-step="${escapeHtml(step.id)}"><strong>${escapeHtml(step.label)}</strong><small>${escapeHtml(step.detail)}</small></div>`).join('');
}

function markStep(node, status = 'done') {
  const item = document.querySelector(`[data-step="${node}"]`);
  if (!item) return;
  item.classList.remove('current');
  item.classList.add(status);
  const next = item.nextElementSibling;
  if (next && status === 'done') next.classList.add('current');
}

function markToolStep(tool) {
  const mapping = { web_search: 'research', web_fetch: 'research', financial_fact_store: 'parse', knowledge_search: 'retrieve', statistics: 'stats', search_marketplace: 'product_search', normalize_product_spec: 'normalize', calculate_value_score: 'score' };
  if (mapping[tool]) markStep(mapping[tool], 'done');
}

function handleEvent(event) {
  const payload = JSON.parse(event.data);
  if (event.type === 'plan.created') {
    startTimeline(payload.steps);
    $('#runTrace').textContent = state.currentRunId?.slice(-8).toUpperCase() || '';
  } else if (event.type === 'workflow.selected') {
    $('#runTrace').textContent = `${payload.workflow || 'workflow'} · ${state.currentRunId?.slice(-8).toUpperCase() || ''}`;
  } else if (event.type === 'react.iteration') {
    markStep('research', 'current');
  } else if (event.type === 'workflow.clarification_required') {
    markStep('clarify', 'done');
    showToast('还需要补充商品品类或预算');
  } else if (event.type === 'product.fallback.required') {
    markStep('recommend', 'done');
    showToast('预算内没有满足条件的商品，请确认是否允许备选');
  } else if (event.type === 'step.started') {
    markStep(payload.node, 'current');
  } else if (event.type === 'tool.completed') {
    markToolStep(payload.tool);
  } else if (event.type === 'step.completed') {
    markStep(payload.node, 'done');
  } else if (event.type === 'knowledge.coverage') {
    markStep('coverage', 'done');
  } else if (event.type === 'tool.warning') {
    showToast(`工具降级：${payload.errorCode || '外部资料暂不可用'}`);
  } else if (event.type === 'skill.failed') {
    showToast(`Skill 降级：${payload.errorCode || payload.skill || '执行失败'}`);
  } else if (event.type === 'knowledge.gap') {
    markStep('retrieve', 'done');
    showToast(`知识库暂无「${payload.entity}」资料`);
  } else if (event.type === 'artifact.generated') {
    markStep('artifact', 'done');
  } else if (event.type === 'run.completed') {
    $('#runStatus').textContent = 'COMPLETED';
    document.querySelectorAll('.timeline-item.current').forEach(item => item.classList.remove('current'));
    state.currentArtifact = payload.artifact;
    if (payload.artifact?.html) {
      $('#artifactCard').classList.remove('hidden');
      $('#artifactTitle').textContent = payload.artifact.title;
      $('#artifactFrame').srcdoc = payload.artifact.html;
    }
    addAssistantMessage(payload.answer, payload.sources || [], payload.artifact);
    state.eventSource?.close();
    $('#prompt').focus();
  } else if (event.type === 'run.failed') {
    $('#runStatus').textContent = 'FAILED';
    showToast(payload.message || 'Agent 执行失败');
    state.eventSource?.close();
  }
}

async function submitPrompt(prompt) {
  if (!prompt || state.currentRunId) return;
  $('#prompt').value = '';
  addUserMessage(prompt);
  const response = await api('/api/runs', { method: 'POST', body: JSON.stringify({ conversationId: state.activeConversationId, prompt }) });
  state.currentRunId = response.runId;
  state.eventSource?.close();
  state.eventSource = new EventSource(`/api/runs/${response.runId}/events`);
  state.eventSource.onmessage = handleEvent;
  state.eventSource.addEventListener('plan.created', handleEvent);
  state.eventSource.addEventListener('workflow.selected', handleEvent);
  state.eventSource.addEventListener('react.iteration', handleEvent);
  state.eventSource.addEventListener('workflow.clarification_required', handleEvent);
  state.eventSource.addEventListener('product.fallback.required', handleEvent);
  state.eventSource.addEventListener('step.started', handleEvent);
  state.eventSource.addEventListener('tool.completed', handleEvent);
  state.eventSource.addEventListener('step.completed', handleEvent);
  state.eventSource.addEventListener('knowledge.coverage', handleEvent);
  state.eventSource.addEventListener('tool.warning', handleEvent);
  state.eventSource.addEventListener('skill.failed', handleEvent);
  state.eventSource.addEventListener('knowledge.gap', handleEvent);
  state.eventSource.addEventListener('artifact.generated', handleEvent);
  state.eventSource.addEventListener('run.completed', event => { handleEvent(event); state.currentRunId = null; });
  state.eventSource.addEventListener('run.failed', event => { handleEvent(event); state.currentRunId = null; });
}

async function bootstrap() {
  const data = await api('/api/bootstrap');
  state.conversations = data.conversations;
  state.activeConversationId = state.conversations[0]?.id;
  renderConversations();
  selectConversation(state.activeConversationId);
}

$('#composer').addEventListener('submit', event => { event.preventDefault(); submitPrompt($('#prompt').value.trim()).catch(error => showToast(error.message)); });
$('#prompt').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('#composer').requestSubmit(); } });
document.querySelectorAll('[data-prompt]').forEach(button => button.addEventListener('click', () => submitPrompt(button.dataset.prompt).catch(error => showToast(error.message))));
$('#newChat').addEventListener('click', async () => { const conversation = await api('/api/conversations', { method: 'POST', body: JSON.stringify({ title: '新建会话' }) }); state.conversations.unshift(conversation); selectConversation(conversation.id); });
$('#openArtifact').addEventListener('click', () => { if (state.currentArtifact?.html) window.open(URL.createObjectURL(new Blob([state.currentArtifact.html], { type: 'text/html' })), '_blank'); });
$('#uploadDocument').addEventListener('click', () => $('#documentFile').click());
$('#documentFile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let index = 0; index < bytes.length; index += chunkSize) binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
    const contentBase64 = btoa(binary);
    const result = await api('/api/knowledge/documents', { method: 'POST', body: JSON.stringify({ filename: file.name, title: file.name.replace(/\.[^.]+$/, ''), mimeType: file.type, contentBase64 }) });
    showToast(result.parsed?.factCount ? `已上传「${file.name}」，识别 ${result.parsed.factCount} 个指标` : `已上传「${file.name}」，但暂未识别到财务指标`);
  } catch (error) {
    showToast(error.message);
  } finally {
    event.target.value = '';
  }
});

function rotatePlaceholder() {
  const prompt = $('#prompt');
  if (!prompt || prompt.value) return;
  prompt.classList.add('placeholder-switching');
  window.setTimeout(() => {
    placeholderIndex = (placeholderIndex + 1) % PLACEHOLDER_EXAMPLES.length;
    prompt.placeholder = PLACEHOLDER_EXAMPLES[placeholderIndex];
    prompt.classList.remove('placeholder-switching');
  }, 220);
}

window.setInterval(rotatePlaceholder, 4200);
bootstrap().catch(error => showToast(error.message));
