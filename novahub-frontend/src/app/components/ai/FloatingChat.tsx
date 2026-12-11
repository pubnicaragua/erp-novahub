import { Table } from "@/app/components/ui/table";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Route, Send, X } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { cn } from '../ui/utils';
import { NovaHubLogo } from '../NovaHubLogo';
import { toast } from '@/app/services/toast';
import { useAuth } from '../../contexts/AuthContext';
import { aiService, type ChatGuide } from '../../services/ai.service';
import { trainingService } from '../../services/training.service';
import { safeGetItem, safeSetItem } from '../../services/safe-storage';
import { GUIDED_TOUR_STARTED_EVENT, requestGuidedTour } from '../../services/guided-tour.service';
import { ERP_GUIDES, findGuide } from '../../guides/catalog';
import { confidentMatch, isHowToQuestion, matchGuides } from '../../guides/match';
import { startGuide } from '../../guides/events';
import type { ErpGuide } from '../../guides/types';
import { ChatGuideBlock } from '../../guides/ChatGuideBlock';

const HISTORY_KEY = 'erp-nova-ai-chat-history';
const CONVERSATION_KEY = 'erp-nova-ai-conversation';
const OPEN_KEY = 'erp-nova-ai-open';

interface ChatMessage {
  id: string;
  role: 'user' | 'bot';
  content: string;
  tourEligible?: boolean;
  /** Guías paso a paso ligadas a la respuesta. */
  guideIds?: string[];
  /** answer: la respuesta es la guía; options: hay que elegir una; related: guías sugeridas. */
  guideMode?: 'answer' | 'options' | 'related';
}

interface DashboardContext {
  source?: string;
  periodFrom?: string;
  periodTo?: string;
}

interface FloatingChatProps {
  initiallyOpen?: boolean;
  initialRequest?: { message?: string; context?: DashboardContext } | null;
}

const WELCOME_MESSAGE = 'Hola. Soy Nova AI, tu asistente empresarial. Puedo revisar ventas, inventario, cartera, caja, clientes y cotizaciones con los datos autorizados de tu empresa, y enseñarte paso a paso cómo hacer cualquier tarea en el sistema.';
const SUGGESTIONS = [
  '¿Cómo va mi negocio hoy?',
  '¿Qué necesita mi atención?',
  '¿Quién me debe?',
  '¿Cómo hago una factura?',
  '¿Cómo cambio los precios de una lista?',
  '¿Dónde veo los reportes?',
];
const GUIDE_MODES = new Set(['answer', 'options', 'related']);

function guideIdsFrom(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = value.filter((id): id is string => typeof id === 'string' && Boolean(findGuide(id)));
  return ids.length ? ids : undefined;
}

/** Texto de una guía para el historial del chat y como respaldo si la IA no responde. */
function guideAsText(guide: ErpGuide) {
  return [`Así se hace «${guide.title}»:`, ...guide.steps.map((step, index) => `${index + 1}. ${step.text}`)].join('\n');
}
const ACTIVITY_STEPS = ['Consultando tus datos…', 'Revisando ventas e inventario…', 'Preparando el resumen…'];

function makeId() {
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function scopedKey(base: string, userId?: string, tenantId?: string) {
  return `${base}.${tenantId || 'current'}.${userId || 'user'}`;
}

function loadHistory(key: string): ChatMessage[] {
  try {
    const raw = safeGetItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((message) => message && typeof message.content === 'string' && (message.role === 'user' || message.role === 'bot')).map((message) => ({ id: message.id || makeId(), role: message.role, content: message.content, tourEligible: Boolean(message.tourEligible), guideIds: guideIdsFrom(message.guideIds), guideMode: GUIDE_MODES.has(message.guideMode) ? message.guideMode : undefined }));
  } catch { return []; }
}

function buildGuides(videos: any[]): ChatGuide[] {
  if (!Array.isArray(videos)) return [];
  return videos.filter((video) => video && video.title).slice(0, 8).map((video) => ({ title: String(video.title), module: video.module ? String(video.module) : 'General', description: video.description ? String(video.description).slice(0, 180) : '' }));
}

/** Guías paso a paso que se envían a Nova para que conteste con los botones reales del ERP. */
function stepGuidesForAi(guides: ErpGuide[]): ChatGuide[] {
  return guides.map((guide) => ({
    title: guide.title.slice(0, 180),
    module: guide.area.slice(0, 80),
    description: guide.summary.slice(0, 220),
    steps: guide.steps.map((step) => step.text.slice(0, 300)).slice(0, 8),
  }));
}

function needsGuidesFor(content: string) {
  return /(cómo|como|dónde|donde|configur|registr|usar|módulo|modulo|manual|ayuda)/i.test(content);
}

function isGuidedTourRequest(content: string) {
  return /(tour|recorrido|gu[ií]a)\s*(guiad[oa])?|mu[eé]strame\s+c[oó]mo/i.test(content);
}

function shouldOfferGuidedTour(content: string, reply = '') {
  const value = `${content} ${reply}`;
  return /(producto|inventario|art[ií]culo|sku)/i.test(value)
    && /(c[oó]mo|ayud|agregar|crear|registr|ingresar|nuevo|usar)/i.test(value);
}

function renderNovaInline(value: string): ReactNode {
  const clean = value
    .replace(/<br\s*\/?>(\s*)/gi, '$1')
    .replace(/<\/?(?:p|div|span|table|thead|tbody|tr|th|td)[^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  const tokens = clean.split(/(\*\*[^*]+\*\*|`[^`]+`|(?<!\*)\*[^*]+\*(?!\*))/g);
  return tokens.map((token, index) => {
    if (token.startsWith('**') && token.endsWith('**')) return <strong key={index}>{token.slice(2, -2)}</strong>;
    if (token.startsWith('`') && token.endsWith('`')) return <code key={index} className="rounded bg-muted px-1 py-0.5 text-[.9em]">{token.slice(1, -1)}</code>;
    if (token.startsWith('*') && token.endsWith('*')) return <em key={index}>{token.slice(1, -1)}</em>;
    return <span key={index}>{token}</span>;
  });
}

function isTableSeparator(line: string) {
  return /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function tableCells(line: string) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function NovaFormattedMessage({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, '\n').replace(/<br\s*\/?>(\s*)/gi, '\n$1').split('\n');
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) { index += 1; continue; }

    if (line.startsWith('```')) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith('```')) { code.push(lines[index]); index += 1; }
      if (index < lines.length) index += 1;
      blocks.push(<pre key={`code-${index}`} className="overflow-x-auto rounded-xl bg-slate-950 p-3 text-xs text-slate-100"><code>{code.join('\n')}</code></pre>);
      continue;
    }

    if (line.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const headers = tableCells(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index].trim().includes('|')) { rows.push(tableCells(lines[index])); index += 1; }
      blocks.push(
        <div key={`table-${index}`} className="overflow-x-auto rounded-xl border border-border/60">
          <Table bare responsiveCards={false} copyableCells={false} className="min-w-full text-left text-xs"><thead className="bg-muted/60"><tr>{headers.map((header, cellIndex) => <th key={cellIndex} className="px-3 py-2 font-bold">{renderNovaInline(header)}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex} className="border-t border-border/50">{headers.map((_, cellIndex) => <td key={cellIndex} className="px-3 py-2 align-top">{renderNovaInline(row[cellIndex] || '')}</td>)}</tr>)}</tbody></Table>
        </div>,
      );
      continue;
    }

    if (/^(?:[-*•])\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^(?:[-*•])\s+/.test(lines[index].trim())) { items.push(lines[index].trim().replace(/^(?:[-*•])\s+/, '')); index += 1; }
      blocks.push(<ul key={`ul-${index}`} className="list-disc space-y-1 pl-5">{items.map((item, itemIndex) => <li key={itemIndex}>{renderNovaInline(item)}</li>)}</ul>);
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\d+[.)]\s+/.test(lines[index].trim())) { items.push(lines[index].trim().replace(/^\d+[.)]\s+/, '')); index += 1; }
      blocks.push(<ol key={`ol-${index}`} className="list-decimal space-y-1 pl-5">{items.map((item, itemIndex) => <li key={itemIndex}>{renderNovaInline(item)}</li>)}</ol>);
      continue;
    }

    if (/^#{1,4}\s+/.test(line) || /^\*\*.+\*\*$/.test(line)) {
      const heading = line.replace(/^#{1,4}\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1');
      blocks.push(<h4 key={`heading-${index}`} className="font-bold text-foreground">{renderNovaInline(heading)}</h4>);
      index += 1;
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length && lines[index].trim() && !lines[index].trim().startsWith('```') && !/^(?:[-*•])\s+/.test(lines[index].trim()) && !/^\d+[.)]\s+/.test(lines[index].trim())) {
      if (lines[index].includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) break;
      paragraph.push(lines[index].trim()); index += 1;
    }
    blocks.push(<p key={`paragraph-${index}`}>{renderNovaInline(paragraph.join(' '))}</p>);
  }
  return <div className="space-y-2">{blocks}</div>;
}

export function FloatingChat({ initiallyOpen = false, initialRequest }: FloatingChatProps = {}) {
  const { user, hasAccess } = useAuth();
  const userId = user?.id || user?.email;
  const tenantId = user?.clientTenantId || user?.tenantId;
  const historyKey = useMemo(() => scopedKey(HISTORY_KEY, userId, tenantId), [tenantId, userId]);
  const conversationStorageKey = useMemo(() => scopedKey(CONVERSATION_KEY, userId, tenantId), [tenantId, userId]);
  const openStorageKey = useMemo(() => scopedKey(OPEN_KEY, userId, tenantId), [tenantId, userId]);
  const userName = user?.name || user?.email || '';
  const greeting = userName ? `Hola, ${userName.split(' ')[0]}. Soy Nova AI, tu asistente empresarial. Puedo revisar los datos autorizados de tu empresa y ayudarte a decidir qué atender primero.` : WELCOME_MESSAGE;
  const [open, setOpen] = useState(() => initiallyOpen || safeGetItem(openStorageKey) === 'true');
  const [input, setInput] = useState(initialRequest?.message || '');
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const history = loadHistory(historyKey);
    return history.length ? history : [{ id: makeId(), role: 'bot', content: greeting }];
  });
  const [typing, setTyping] = useState(false);
  const [activityIndex, setActivityIndex] = useState(0);
  const [guidesLoaded, setGuidesLoaded] = useState(false);
  const [conversationId, setConversationId] = useState(() => safeGetItem(conversationStorageKey) || undefined);
  const [dashboardContext, setDashboardContext] = useState<DashboardContext | undefined>(initialRequest?.context);
  const guidesRef = useRef<ChatGuide[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const history = loadHistory(historyKey);
      setMessages(history.length ? history : [{ id: makeId(), role: 'bot', content: greeting }]);
      setConversationId(safeGetItem(conversationStorageKey) || undefined);
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [conversationStorageKey, greeting, historyKey]);
  useEffect(() => { try { safeSetItem(historyKey, JSON.stringify(messages.slice(-60))); } catch { /* el chat sigue funcionando */ } }, [historyKey, messages]);
  useEffect(() => { safeSetItem(openStorageKey, String(open)); }, [open, openStorageKey]);
  useEffect(() => { if (!typing) return undefined; const timer = window.setInterval(() => setActivityIndex((current) => (current + 1) % ACTIVITY_STEPS.length), 1300); return () => window.clearInterval(timer); }, [typing]);
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [messages, typing, open]);

  const loadGuides = useCallback(async () => {
    if (guidesLoaded) return;
    try {
      const res = (await trainingService.getVideos(undefined, undefined)) as any;
      guidesRef.current = buildGuides(Array.isArray(res) ? res : res?.data);
    } catch { /* las herramientas de negocio no dependen de las guías */ } finally { setGuidesLoaded(true); }
  }, [guidesLoaded]);

  const appendTourResult = useCallback((result: ReturnType<typeof requestGuidedTour>) => {
    setMessages((current) => [...current, {
      id: makeId(),
      role: 'bot',
      content: result.started
        ? `Perfecto. Inicié el tour guiado de esta vista${result.label ? ` (${result.label.replace(/^Cómo\s*/i, '')})` : ''}. Avanza con las flechas o selecciona el elemento resaltado para seguir.`
        : 'No encontré un tour guiado disponible en esta vista. Abre una sección del ERP que tenga el icono de ayuda y vuelve a pedírmelo.',
    }]);
  }, []);

  const startGuidedTour = useCallback(() => {
    setOpen(false);
    const result = requestGuidedTour();
    appendTourResult(result);
  }, [appendTourResult]);

  const runGuide = useCallback((guide: ErpGuide) => {
    setOpen(false);
    startGuide(guide.id);
  }, []);

  const showGuide = useCallback((guide: ErpGuide) => {
    setMessages((current) => [...current, { id: makeId(), role: 'bot', content: guideAsText(guide), guideIds: [guide.id], guideMode: 'answer' }]);
  }, []);

  const sendMessage = useCallback(async (raw: string) => {
    const content = raw.trim();
    if (!content || typing) return;
    const contextForMessage = dashboardContext;
    const userMessage: ChatMessage = { id: makeId(), role: 'user', content };
    setMessages((current) => [...current, userMessage]);
    setInput('');
    setDashboardContext(undefined);

    // Preguntas de «cómo se hace»: se contestan con la guía exacta, sin esperar a la IA,
    // para que la respuesta use siempre los botones reales del sistema.
    const howTo = isHowToQuestion(content) || isGuidedTourRequest(content);
    const matches = howTo ? matchGuides(content, ERP_GUIDES) : [];
    const best = confidentMatch(matches);
    if (best) {
      showGuide(best.guide);
      return;
    }
    if (matches.length > 1 && !contextForMessage) {
      setMessages((current) => [...current, { id: makeId(), role: 'bot', content: 'Encontré varias guías parecidas. ¿Cuál necesitas?', guideIds: matches.map((match) => match.guide.id), guideMode: 'options' }]);
      return;
    }

    if (isGuidedTourRequest(content)) {
      setOpen(false);
      appendTourResult(requestGuidedTour());
      return;
    }

    setTyping(true);
    setActivityIndex(0);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (needsGuidesFor(content)) await loadGuides();
      const related = matches.map((match) => match.guide);
      const guides = [...stepGuidesForAi(related), ...(needsGuidesFor(content) ? guidesRef.current : [])];
      const response = await aiService.chat(content, { conversationId, dashboardContext: contextForMessage, guides: guides.length ? guides : undefined }, controller.signal);
      if (controller.signal.aborted) return;
      if (response.conversationId) { setConversationId(response.conversationId); safeSetItem(conversationStorageKey, response.conversationId); }
      setMessages((current) => [...current, {
        id: makeId(), role: 'bot', content: response.reply,
        tourEligible: !related.length && shouldOfferGuidedTour(content, response.reply),
        guideIds: related.length ? related.map((guide) => guide.id) : undefined,
        guideMode: related.length ? 'related' : undefined,
      }]);
    } catch (error: any) {
      if (controller.signal.aborted || error?.name === 'AbortError') return;
      // Si la IA no responde pero la pregunta tiene guía, la guía sigue funcionando.
      if (matches[0]) { showGuide(matches[0].guide); return; }
      const fallback = error?.message || 'No pude consultar Nova AI en este momento. Inténtalo de nuevo.';
      setMessages((current) => [...current, { id: makeId(), role: 'bot', content: fallback }]);
      toast.apiFailure(error, 'No se pudo completar la consulta a Nova AI. Inténtalo de nuevo.');
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) setTyping(false);
    }
  }, [appendTourResult, conversationId, conversationStorageKey, dashboardContext, loadGuides, showGuide, typing]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      setOpen(true);
      if (detail?.context) setDashboardContext(detail.context as DashboardContext);
      if (detail?.message) { setInput(String(detail.message)); window.setTimeout(() => inputRef.current?.focus(), 100); }
    };
    window.addEventListener('open-erp-chat', handler);
    return () => window.removeEventListener('open-erp-chat', handler);
  }, []);
  useEffect(() => {
    const closeChatForTour = () => setOpen(false);
    window.addEventListener(GUIDED_TOUR_STARTED_EVENT, closeChatForTour);
    return () => window.removeEventListener(GUIDED_TOUR_STARTED_EVENT, closeChatForTour);
  }, []);
  useEffect(() => { if (open) window.setTimeout(() => inputRef.current?.focus(), 120); }, [open]);

  const chatLayer = <>
    <motion.button type="button" onClick={() => setOpen((value) => !value)} className="group fixed bottom-4 right-3 z-[9000] flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-primary to-emerald-600 text-primary-foreground shadow-2xl shadow-primary/40 ring-4 ring-primary/15 transition-[transform,box-shadow] hover:scale-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 active:scale-95 sm:bottom-6 sm:right-4 sm:size-12" initial={{ scale: 0 }} animate={{ scale: 1 }} whileHover={{ scale: 1.08 }} whileTap={{ scale: 0.92 }} aria-label={open ? 'Cerrar Nova AI' : 'Abrir Nova AI'} title="Preguntar a Nova">
      <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-background bg-emerald-300" />
      <AnimatePresence mode="wait" initial={false}>{open ? <motion.span key="close" initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }}><X className="size-4.5 sm:size-5" /></motion.span> : <motion.span key="chat" initial={{ rotate: 90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: -90, opacity: 0 }}><NovaHubLogo size={25} className="rounded-full bg-white p-1" /></motion.span>}</AnimatePresence>
    </motion.button>
    <AnimatePresence>{open && <motion.div data-nova-ai-chat="true" initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.96 }} transition={{ type: 'spring', stiffness: 300, damping: 28 }} className="fixed right-4 bottom-24 z-[9000] flex h-[70vh] max-h-[640px] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-border/60 bg-background shadow-2xl shadow-black/40">
      <div className="relative shrink-0 overflow-hidden bg-gradient-to-br from-primary via-primary to-emerald-600 p-4 text-primary-foreground"><div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.15),transparent_55%)]" /><div className="relative flex items-center gap-3"><div className="flex size-10 items-center justify-center rounded-xl bg-white p-1.5 ring-1 ring-white/40"><NovaHubLogo size={28} className="rounded-full" /></div><div className="min-w-0 flex-1"><h3 className="truncate text-sm font-black uppercase tracking-wider">Nova AI</h3><p className="truncate text-[11px] font-medium text-primary-foreground/75">Asistente empresarial con tus datos</p></div><button type="button" onClick={startGuidedTour} className="hidden h-8 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-[10px] font-black uppercase tracking-wider text-primary-foreground/90 transition-colors hover:bg-white/25 sm:flex" aria-label="Iniciar tour guiado" title="Iniciar tour guiado"><Route className="size-3.5" /> Tour guiado</button><button type="button" onClick={() => setOpen(false)} className="flex size-8 items-center justify-center rounded-lg bg-white/10 text-primary-foreground/90 transition-colors hover:bg-white/25" aria-label="Cerrar chat"><X className="size-4" /></button></div><button type="button" onClick={startGuidedTour} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] font-black uppercase tracking-wider text-primary-foreground transition-colors hover:bg-white/20 sm:hidden" aria-label="Iniciar tour guiado"><Route className="size-3.5" /> Iniciar tour guiado</button></div>
      <div ref={scrollRef} className="scrollbar-overlay flex-1 space-y-3 overflow-y-auto bg-muted/20 p-4">{messages.map((message) => <div key={message.id} className={cn('flex w-full', message.role === 'user' ? 'justify-end' : 'justify-start')}><div className={cn('max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm', message.role === 'user' ? 'whitespace-pre-wrap rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md border border-border/50 bg-background text-foreground')}>{message.role === 'bot' ? <>{message.guideMode === 'answer' && message.guideIds ? <ChatGuideBlock guideIds={message.guideIds} mode="answer" hasAccess={hasAccess} onRun={runGuide} onShow={showGuide} /> : <NovaFormattedMessage content={message.content} />}{message.guideIds && message.guideMode && message.guideMode !== 'answer' && <ChatGuideBlock guideIds={message.guideIds} mode={message.guideMode} hasAccess={hasAccess} onRun={runGuide} onShow={showGuide} />}{message.tourEligible && <button type="button" onClick={startGuidedTour} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-black text-primary transition-colors hover:bg-primary/20"><Route className="size-3.5" /> Hacer tour guiado</button>}</> : message.content}</div></div>)}{typing && <div className="flex w-full justify-start"><div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-border/50 bg-background px-4 py-3 text-xs text-muted-foreground shadow-sm"><span className="size-1.5 animate-pulse rounded-full bg-primary" /><span>{ACTIVITY_STEPS[activityIndex]}</span></div></div>}</div>
      {messages.length <= 1 && !typing && <div className="shrink-0 space-y-1.5 border-t border-border/40 px-3 pt-2.5 pb-1.5"><p className="px-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Pregúntale a Nova</p>{SUGGESTIONS.map((suggestion) => <button key={suggestion} type="button" onClick={() => void sendMessage(suggestion)} className="flex w-full items-center gap-2 rounded-xl border border-border/40 bg-muted/40 px-3 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"><NovaHubLogo size={14} className="shrink-0 rounded-full" />{suggestion}</button>)}</div>}
      <div className="flex shrink-0 items-center gap-2 border-t border-border/40 bg-background p-3"><Input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void sendMessage(input); } }} placeholder="Pregunta por tus datos o cómo hacer algo…" className="h-11 rounded-2xl border-border/50 bg-muted/30 focus:bg-background" disabled={typing} /><Button type="button" onClick={() => void sendMessage(input)} disabled={!input.trim() || typing} className="size-11 shrink-0 rounded-2xl bg-gradient-to-br from-primary to-emerald-600 text-primary-foreground shadow-lg shadow-primary/30" aria-label="Enviar pregunta"><Send className="size-4" /></Button></div>
    </motion.div>}</AnimatePresence>
  </>;

  // The dashboard shell is a fixed stacking context while Radix dialogs are
  // portaled to document.body. Portaling Nova AI to the same root guarantees
  // it remains above full-screen product forms without relying on a child
  // z-index that cannot escape the dashboard stacking context.
  return typeof document === 'undefined' ? null : createPortal(chatLayer, document.body);
}
