import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, openFile } from '../api';
import { Badge, Card, Field, FileChips, Modal, PageHeader, Seg, useFetch, useSession, useToast, Loading, Empty, fmtDateTime, ROLE_LABEL, Confirm, initials } from '../ui';

function Body({ text }) {
  const toast = useToast();
  const parts = String(text).split(/(\/api\/payments\/\d+\/receipt)/g);
  return <div className="bubble-body">{parts.map((p, i) => (/^\/api\/payments\/\d+\/receipt$/.test(p)
    ? <button key={i} className="file-chip" onClick={() => openFile(p.replace('/api', '')).catch((e) => toast(e.message, 'err'))}>Télécharger le reçu PDF</button> : <span key={i}>{p}</span>))}</div>;
}

function Compose({ draft, reply, onClose, onDone }) {
  const toast = useToast(); const { me } = useSession();
  const contacts = useFetch('/messages/contacts');
  const [v, setV] = useState({ subject: draft ? draft.subject : reply ? `Re: ${reply.subject.replace(/^Re: /, '')}` : '', body: draft ? draft.body : '', important: draft ? draft.important : false, student_id: draft ? draft.student_id || '' : reply ? reply.student_id || '' : '' });
  const [to, setTo] = useState(draft ? draft.draft_recipients || [] : reply ? reply.to : []);
  const [q, setQ] = useState(''); const [files, setFiles] = useState([]); const [err, setErr] = useState(null);
  const list = (contacts.data || []).filter((c) => !q || `${c.first_name} ${c.last_name} ${c.detail || ''} ${ROLE_LABEL[c.role]}`.toLowerCase().includes(q.toLowerCase()));
  const names = (contacts.data || []).filter((c) => to.includes(c.id));
  const go = async (send) => {
    setErr(null);
    try {
      if (draft) {
        await api(`/messages/${draft.id}`, { method: 'PUT', body: { ...v, recipients: to } });
        if (send) await api(`/messages/${draft.id}/send`, { method: 'POST' });
      } else {
        const f = new FormData();
        Object.entries(v).forEach(([k, x]) => f.append(k, x));
        f.append('recipients', to.join(',')); f.append('send', send ? 'true' : 'false');
        if (reply) f.append('thread_id', reply.root);
        files.forEach((x) => f.append('files', x));
        await api('/messages', { method: 'POST', form: f });
      }
      toast(send ? 'Message envoyé — destinataires notifiés' : 'Brouillon enregistré'); onDone();
    } catch (e) { setErr(e.message); }
  };
  return (
    <Modal wide title={reply ? 'Répondre' : draft ? 'Modifier le brouillon' : 'Nouveau message'} onClose={onClose}
      footer={<><span className="lock small" style={{ marginRight: 'auto' }}>Une fois envoyé, un message ne peut être ni modifié ni supprimé.</span><button className="btn ghost" onClick={() => go(false)}>Enregistrer en brouillon</button><button className="btn" onClick={() => go(true)}>Envoyer</button></>}>
      <div className="grid g2" style={{ gap: 18 }}>
        <div>
          <Field label={`Destinataires autorisés pour le rôle ${ROLE_LABEL[me.user.role]}`}>
            <input type="search" placeholder="Rechercher un contact…" value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          <div style={{ maxHeight: 280, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 5, background: '#FFFDF8' }}>
            {contacts.loading ? <Loading /> : list.slice(0, 150).map((c) => (
              <label key={c.id} className="check" style={{ padding: '7px 10px', borderBottom: '1px solid var(--line)', cursor: 'pointer' }}>
                <input type="checkbox" checked={to.includes(c.id)} onChange={(e) => setTo(e.target.checked ? [...to, c.id] : to.filter((x) => x !== c.id))} />
                <span><b>{c.first_name} {c.last_name}</b> <span className="muted small">{ROLE_LABEL[c.role]}{c.detail ? ` · ${c.detail}` : ''}</span></span>
              </label>))}
          </div>
          {names.length > 0 && <p className="small">À : {names.map((n) => `${n.first_name} ${n.last_name}`).join(', ')}</p>}
        </div>
        <div>
          <Field label="Objet" required><input value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></Field>
          <Field label="Message" required><textarea style={{ minHeight: 170 }} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
          {!draft && <Field label="Pièces jointes (facultatif)"><input type="file" multiple onChange={(e) => setFiles([...e.target.files])} /></Field>}
          <label className="check"><input type="checkbox" checked={!!v.important} onChange={(e) => setV({ ...v, important: e.target.checked })} />Message important (notification e-mail + push)</label>
        </div>
      </div>
      {err && <div className="alert danger mt16"><span className="ai">!</span>{err}</div>}
    </Modal>
  );
}

export default function Messages() {
  const { me } = useSession(); const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const [box, setBox] = useState('inbox');
  const [sel, setSel] = useState(sp.get('id') ? +sp.get('id') : null);
  const [compose, setCompose] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const list = useFetch(`/messages?box=${box}`);
  const thread = useFetch(sel ? `/messages/${sel}` : null);
  useEffect(() => { if (sp.get('id')) { setSel(+sp.get('id')); setSp({}, { replace: true }); } }, [sp]); // eslint-disable-line
  const items = list.data || [];
  const unread = useMemo(() => items.filter((m) => box === 'inbox' && !m.read_at).length, [items, box]);
  const hide = async () => { await api(`/messages/${sel}/hide`, { method: 'POST' }); toast('Message masqué de votre boîte (l\'historique est conservé)'); setSel(null); setConfirm(null); list.reload(); };
  const delDraft = async (id) => { await api(`/messages/${id}`, { method: 'DELETE' }); toast('Brouillon supprimé'); setSel(null); setConfirm(null); list.reload(); };
  const t = thread.data;
  const last = t && t.thread[t.thread.length - 1];
  const replyTo = t && !t.draft && { root: t.root, subject: t.thread[0].subject, student_id: t.thread[0].student_id,
    to: [...new Set(t.thread.flatMap((m) => [m.sender_id, ...(m.recipients || []).map((r) => r.id)]))].filter((id) => id !== me.user.id) };
  return (
    <>
      <PageHeader n="09" kicker="Communication" title="Messagerie" desc="Enseignant ↔ parent, administration ↔ parent, administration ↔ élève. Les destinataires sont filtrés selon votre rôle.">
        <button className="btn" onClick={() => setCompose({})}>+ Nouveau message</button>
      </PageHeader>
      <Card flush>
        <div className="mail">
          <div className="mail-list">
            <div style={{ padding: 12, borderBottom: '1px solid var(--line)' }}><Seg value={box} onChange={(b) => { setBox(b); setSel(null); }} options={[{ value: 'inbox', label: `Reçus${unread ? ` (${unread})` : ''}` }, { value: 'sent', label: 'Envoyés' }, { value: 'drafts', label: 'Brouillons' }]} /></div>
            {list.loading ? <Loading /> : items.length === 0 ? <Empty title="Boîte vide" /> : items.map((m) => (
              <div key={m.id} className={`mail-item ${sel === m.id ? 'on' : ''} ${box === 'inbox' && !m.read_at ? 'unread' : ''}`} onClick={() => setSel(m.id)}>
                <div className="mi-top"><b>{box === 'inbox' ? m.sender : box === 'sent' ? m.recipients : 'Brouillon'}</b>{m.important && <Badge tone="bad">Important</Badge>}<span style={{ marginLeft: 'auto' }}>{fmtDateTime(m.sent_at || m.created_at)}</span></div>
                <div className="mi-s">{box === 'inbox' && !m.read_at && <span className="dot-c" style={{ background: 'var(--navy-600)', marginRight: 6 }} />}{m.subject}</div>
                <div className="mi-p">{m.preview}</div>
                {box === 'sent' && <div className="small muted">Lu par {m.read_count}/{m.recipient_count}</div>}
              </div>
            ))}
          </div>
          <div className="thread">
            {!sel ? <Empty title="Sélectionnez une conversation" /> : thread.loading ? <Loading /> : thread.error ? <div className="error-box">{thread.error.message}</div> : (
              <>
                <div className="row-flex mb16">
                  <h2 style={{ fontSize: 22 }}>{t.thread[0] ? t.thread[0].subject : t.draft.subject}</h2>
                  {t.student && <Badge>Élève : {t.student.first_name} {t.student.last_name}</Badge>}
                  <span style={{ marginLeft: 'auto' }} className="btn-row">
                    {t.draft ? <><button className="btn sm" onClick={() => setCompose({ draft: t.draft })}>Modifier / envoyer</button><button className="btn danger sm" onClick={() => setConfirm({ draft: t.draft.id })}>Supprimer le brouillon</button></>
                      : <><button className="btn sm" onClick={() => setCompose({ reply: replyTo })}>Répondre</button>{box === 'inbox' && <button className="btn ghost sm" onClick={() => setConfirm({ hide: true })}>Masquer de ma boîte</button>}</>}
                  </span>
                </div>
                {t.draft ? <div className="bubble"><Body text={t.draft.body} /></div> : t.thread.map((m) => (
                  <div key={m.id} className={`bubble ${m.sender_id === me.user.id ? 'mine' : ''}`}>
                    <div className="bubble-h"><span className="avatar" style={{ width: 26, height: 26, fontSize: 11 }}>{initials(m.sender)}</span><b>{m.sender}</b><span>{ROLE_LABEL[m.sender_role]}</span><span>· {fmtDateTime(m.sent_at)}</span>
                      <span style={{ marginLeft: 'auto' }}>{(m.recipients || []).map((r) => r.read_at ? `✓ lu par ${r.name}` : `${r.name}`).join(' · ')}</span></div>
                    <Body text={m.body} />
                    {m.files && <div className="mt8"><FileChips files={m.files} /></div>}
                  </div>
                ))}
                {last && !t.draft && <p className="lock">🔒 Historique en lecture seule — les messages envoyés sont immuables. Chaque consultation est journalisée.</p>}
              </>
            )}
          </div>
        </div>
      </Card>
      {compose && <Compose draft={compose.draft} reply={compose.reply} onClose={() => setCompose(null)} onDone={() => { setCompose(null); list.reload(); thread.reload(); }} />}
      {confirm && <Confirm danger text={confirm.hide ? 'Masquer ce message de votre boîte de réception ? La copie de l\'expéditeur et l\'historique sont conservés.' : 'Supprimer définitivement ce brouillon ?'} onClose={() => setConfirm(null)} onYes={() => (confirm.hide ? hide() : delDraft(confirm.draft))} />}
    </>
  );
}
