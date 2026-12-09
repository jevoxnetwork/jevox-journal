import {discordGuild, discordIdValid, discordRequest} from './discord-api.mjs';

export const transcriptChannel = '1580172301385736212';
const log = '/channels/' + transcriptChannel;
const readyStatus = 'ready-v2';
const contentIntents = (1 << 18) | (1 << 19);
const editableIntents = (1 << 13) | (1 << 15) | (1 << 19);

async function discordJson(token, path, operation) {
  const response = await discordRequest(token, path);
  if (!response.ok) throw Error(operation + ' HTTP ' + response.status);
  return response.json();
}

async function ensureTranscriptAccess(token) {
  const channel = await discordJson(token, log, 'Transcript channel');
  if (channel.guild_id !== discordGuild || ![0, 5].includes(channel.type)) throw Error('Invalid transcript channel');
  const app = await discordJson(token, '/applications/@me', 'Transcript app');
  if ((app.flags & contentIntents) !== 0) return;
  const response = await discordRequest(token, '/applications/@me', 'PATCH', {
    flags: (app.flags & editableIntents) | (1 << 19),
  });
  if (!response.ok || !((await response.json()).flags & contentIntents)) throw Error('Transcript requires Message Content Intent');
}

export async function prepareTicketTranscripts(env) {
  if (!env.DISCORD_BOT_TOKEN) return;
  const db = env.DB;
  const check = await db.prepare(`UPDATE discord_ticket_setup SET transcript_check_after=unixepoch()+300
    WHERE id=1 AND transcript_status IS NOT ? AND transcript_check_after<=unixepoch() RETURNING id`).bind(readyStatus).first();
  if (!check) return;
  let status = readyStatus;
  try {
    await ensureTranscriptAccess(env.DISCORD_BOT_TOKEN);
    const {results}=await db.prepare(`SELECT nickname,author_id,closed_by,closed_at,transcript_message_id
      FROM discord_tickets WHERE transcript_message_id IS NOT NULL AND deleted_at IS NOT NULL`).all();
    for(const ticket of results){
      const response=await discordRequest(env.DISCORD_BOT_TOKEN,log+'/messages/'+ticket.transcript_message_id,'PATCH',{
        content:transcriptLogContent(ticket,true),
        allowed_mentions:{parse:[]},
      });
      if(!response.ok&&response.status!==404)throw Error('Transcript label update HTTP '+response.status);
    }
  } catch (error) {
    status = error.message;
  }
  await db.prepare('UPDATE discord_ticket_setup SET transcript_status=? WHERE id=1').bind(status).run();
}

const timestamp = seconds => new Date(seconds * 1000).toISOString();
const messageTime = message => message.timestamp || new Date(Number(BigInt(message.id) >> 22n) + 1420070400000).toISOString();

function componentText(components) {
  return (components || []).flatMap(component => component.type === 10
    ? [component.content]
    : componentText(component.components));
}

function messageText(message) {
  const author = message.author;
  const name = author?.global_name || author?.username || 'Неизвестный автор';
  const lines = [
    message.content,
    ...componentText(message.components),
    ...(message.embeds || []).flatMap(embed => [embed.title,embed.description,
      ...(embed.fields || []).map(field => field.name + ': ' + field.value)]),
    ...(message.attachments || []).map(file => 'Вложение: ' + file.filename + ' — ' + file.url),
    ...(message.sticker_items || []).map(sticker => 'Стикер: ' + sticker.name),
  ].filter(Boolean);
  return '[' + messageTime(message) + '] ' + name + ' (' + (author?.id || '—') + ')\n'
    + (lines.join('\n') || '[Сообщение без текста]') + '\n\n';
}

async function history(token, ticket) {
  const path = '/channels/' + ticket.channel_id + '/messages?limit=100';
  const entries = [];
  let before;
  for (;;) {
    const page = await discordJson(token, path + (before ? '&before=' + before : ''), 'Ticket history');
    if (!Array.isArray(page) || page.some(message => !discordIdValid(message.id))) throw Error('Invalid ticket history');
    entries.push(...page.map(messageText));
    if (page.length < 100) break;
    const cursor = page.at(-1).id;
    if (before && BigInt(cursor) >= BigInt(before)) throw Error('Ticket history pagination did not advance');
    before = cursor;
  }
  if (!entries.length && ticket.message_id) throw Error('Ticket history is empty or inaccessible');
  return entries.reverse();
}

function transcriptLogContent(ticket, final) {
  return '**Тикет закрыт** · ' + ticket.nickname + '\n'
    + 'Автор <@' + ticket.author_id + '> · Закрыл <@' + ticket.closed_by + '>\n'
    + '<t:' + ticket.closed_at + ':f>' + (final ? '' : ' · На момент закрытия');
}

function transcriptForm(ticket, entries, final, replacing) {
  const filename = 'ticket-' + ticket.id + '.txt';
  const stage = final ? 'Перед удалением канала' : 'На момент закрытия';
  const summary = [
    'Тикет ' + ticket.id,
    'Тема: ' + ticket.kind,
    'Игрок: ' + ticket.nickname,
    'Канал: ' + ticket.channel_id,
    'Автор: ' + ticket.author_id,
    'Открыт: ' + timestamp(ticket.created_at),
    'Закрыт: ' + timestamp(ticket.closed_at) + ' · ' + ticket.closed_by,
    'Архив: ' + stage.toLowerCase(),
    'Сообщений: ' + entries.length,
  ].join('\n');
  const form = new FormData();
  const payload = {
    content: transcriptLogContent(ticket, final),
    allowed_mentions: {parse:[]},
    attachments: [{id:0, filename}],
    ...(!replacing ? {nonce:'ta-' + ticket.id,enforce_nonce:true} : {}),
  };
  form.append('payload_json', JSON.stringify(payload));
  form.append('files[0]', new Blob(['\uFEFF',summary,'\n\n',...entries], {type:'text/plain;charset=utf-8'}), filename);
  return form;
}

export async function publishTicketTranscript(env, ticket, final = false) {
  const {DB:db,DISCORD_BOT_TOKEN:token} = env;
  await ensureTranscriptAccess(token);
  const entries = await history(token, ticket);
  const collection = log + '/messages';
  let response;
  if (ticket.transcript_message_id) {
    response = await discordRequest(token, collection + '/' + ticket.transcript_message_id, 'PATCH', transcriptForm(ticket, entries, final, true));
  }
  if (!response || response.status === 404) {
    response = await discordRequest(token, collection, 'POST', transcriptForm(ticket, entries, final, false));
  }
  if (!response.ok) throw Error('Ticket transcript upload HTTP ' + response.status);
  const message = await response.json();
  if (!discordIdValid(message.id) || !message.attachments?.some(file => file.filename === 'ticket-' + ticket.id + '.txt')) {
    throw Error('Discord did not confirm the ticket transcript');
  }
  const saved = await db.prepare(`UPDATE discord_tickets SET transcript_message_id=?,leased_until=unixepoch()+60
    WHERE id=? AND attempts=? AND deleted_at IS NULL`).bind(message.id,ticket.id,ticket.attempts).run();
  if ((saved.meta?.changes ?? saved.changes) !== 1) throw Error('Ticket archive lease changed');
}
