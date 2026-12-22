import{t as e}from"./settings-C_tVe1L2.js";import{R as t,Tt as n,_ as r,jt as i,v as a}from"./vault-core-dL3-XWqN.js";import{n as o,r as s}from"./capacity-DQieoEGD.js";import{at as c,ot as l}from"./index-BvChL01E.js";import{m as u,p as d}from"./money-BfyMvdmx.js";import{i as f,n as p,t as m}from"./rbac-p3Q15qXv.js";import{j as h}from"./auth.service-BSyRjPGw.js";import{r as g}from"./audit.service-DNgXY4_0.js";var _=1048576,v=t.receiptBytes/_,y=120,b={maxMb:v,types:null},x=/^data:([a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*)(?:;name=([A-Za-z0-9%_.!~*'()-]+))?;base64,/,S=/^data:([^;,]*)(?:;name=([^;,]*))?;base64,/,C=/^[a-z0-9][a-z0-9.+-]{0,63}\/[a-z0-9][a-z0-9.+-]{0,126}$/,w=2048,T={"image/png":`png`,"image/jpeg":`jpg`,"image/webp":`webp`,"image/gif":`gif`},E={jpeg:`jpg`,tiff:`tif`,htm:`html`};function D(e,t,n=0){return t.every((t,r)=>e[n+r]===t)}var O=e=>[...e].map(e=>e.charCodeAt(0));function k(e,t){switch(e){case`image/png`:return D(t,[137,80,78,71,13,10,26,10]);case`image/jpeg`:return D(t,[255,216,255]);case`image/gif`:return D(t,O(`GIF87a`))||D(t,O(`GIF89a`));case`image/webp`:return D(t,O(`RIFF`))&&D(t,O(`WEBP`),8);default:return!1}}function A(e){let t=[...e.normalize(`NFC`).replace(/[\p{Cc}\p{Cf}\p{Cs}\\/:*?"<>|]/gu,`_`).trim()];if(t.length<=y)return t.join(``);let n=/\.[^.]{1,16}$/u.exec(t.join(``))?.[0]??``;return t.slice(0,y-[...n].length).join(``)+n}function ee(e,t,n){let r=t.toLowerCase().split(`;`)[0].trim(),i=A(e);return`data:${C.test(r)?r:`application/octet-stream`}${i?`;name=${encodeURIComponent(i)}`:``};base64,${n}`}function j(e){if(!e)return null;try{return A(decodeURIComponent(e))||null}catch{return null}}function M(e){let t=e.indexOf(`,`)+1,n=e.endsWith(`==`)?2:+!!e.endsWith(`=`);return(e.length-t)/4*3-n}function N(e){let t=S.exec(e.slice(0,w));return{name:j(t?.[2]),mime:t?.[1]??`application/octet-stream`,bytes:M(e)}}function P(e){let{mime:t}=N(e);if(!(t in T))return!1;let n=e.indexOf(`,`)+1;try{return k(t,Uint8Array.from(atob(e.slice(n,n+16)),e=>e.charCodeAt(0)))}catch{return!1}}function F(e){let{name:t,mime:n}=N(e);if(t)return t;let r=T[n];return r?`receipt.${r}`:`receipt`}function I(e){return E[e]??e}function te(e,t){if(e==null)return T[t]??null;let n=e.lastIndexOf(`.`);return n<0?null:I(e.slice(n+1).toLowerCase())}function L(e,t,n){if(e.types===null)return!0;let r=te(t,n);return r!==null&&e.types.includes(r)}function R(e){if(e.types===null)return;let t=Object.entries(E).filter(([,t])=>e.types?.includes(t)).map(([e])=>e);return[...e.types,...t].map(e=>`.${e}`).join(`,`)}function z(e){let t=new Set;for(let n of e.split(/[\s,;]+/)){if(!n)continue;let e=n.toLowerCase().replace(/^\*?\./,``);if(!/^[a-z0-9]{1,10}$/.test(e))throw new i(`RECEIPT_TYPES`);t.add(I(e))}if(t.size===0||t.size>50)throw new i(`RECEIPT_TYPES`);return[...t]}function B(e){if(!Number.isInteger(e.maxMb)||e.maxMb<1||e.maxMb>v)throw new i(`RECEIPT_LIMIT`);return{maxMb:e.maxMb,types:e.types===null?null:z(e.types.join(`,`))}}function ne(e){if(e==null)return b;try{let t=a(e,{maxChars:4096}),n=t?.types;return n!==null&&!(Array.isArray(n)&&n.every(e=>typeof e==`string`))?b:B({maxMb:Number(t?.maxMb),types:n})}catch(e){if(e instanceof r||e instanceof i)return b;throw e}}function re(e){return e.length===0||e.length%4!=0?!1:!/[^A-Za-z0-9+/]/.test(e.endsWith(`==`)?e.slice(0,-2):e.endsWith(`=`)?e.slice(0,-1):e)}function ie(e,n=b){let r=Math.min(n.maxMb*_,t.receiptBytes);if(e.length>Math.ceil(r/3)*4+w)throw new i(`RECEIPT_SIZE`);let a=x.exec(e.slice(0,w));if(!a||!re(e.slice(a[0].length)))throw new i(`RECEIPT_INVALID`);if(M(e)>r)throw new i(`RECEIPT_SIZE`);if(!L(n,j(a[2]),a[1]))throw new i(`RECEIPT_TYPE`)}function V(e){return f(e)?{sql:`1 = 1`,params:[]}:e.groupId==null?{sql:`1 = 0`,params:[]}:{sql:`t.group_id = ?`,params:[e.groupId]}}function H(e){if(!p(e,m.READ_TRANSACTIONS)&&!p(e,m.READ_DASHBOARD))throw new n}function U(e){return{id:Number(e.id),type:e.type===`INCOME`?`INCOME`:`EXPENSE`,icon:e.icon==null?null:String(e.icon),nameEn:String(e.name_en),nameUzLatn:String(e.name_uz_latn),nameUzCyrl:String(e.name_uz_cyrl),nameRu:String(e.name_ru)}}function W(e){return{id:String(e.id),type:e.type===`INCOME`?`INCOME`:`EXPENSE`,amountMinor:Number(e.amount_minor),currency:String(e.currency),categoryId:Number(e.category_id),userId:String(e.user_id),userEmail:String(e.user_email),groupId:Number(e.group_id),groupName:String(e.group_name),date:String(e.transaction_date),notes:e.notes==null?null:String(e.notes),hasReceipt:Number(e.has_receipt)===1,createdAt:String(e.created_at),updatedAt:String(e.updated_at),nameEn:String(e.name_en),nameUzLatn:String(e.name_uz_latn),nameUzCyrl:String(e.name_uz_cyrl),nameRu:String(e.name_ru)}}function G(e,t){return t===`uz-Latn`?e.nameUzLatn:t===`uz-Cyrl`?e.nameUzCyrl:t===`ru`?e.nameRu:e.nameEn}function K(e){return H(e.user),e.db.query(`SELECT id, name_en, name_uz_latn, name_uz_cyrl, name_ru, type, icon
       FROM categories
       ORDER BY type, id`).map(U)}function q(e,t){if(!f(e)&&e.groupId!==t)throw new n}function J(t){return H(t.user),ne(e(t.db,`receipt_policy`))}function Y(e,n,r=null){if(n.type!==`INCOME`&&n.type!==`EXPENSE`)throw new i(`TYPE`);if(!h(n.currency))throw new i(`CURRENCY`);let a=d(String(n.amount),n.currency);if(!l(n.date))throw new i(`DATE`);let c=e.db.queryOne(`SELECT id, type FROM categories WHERE id = ?`,[n.categoryId]);if(!c||c.type!==n.type)throw new i(`CATEGORY`);if(e.db.queryValue(`SELECT id FROM groups WHERE id = ?`,[n.groupId])==null)throw new i(`GROUP`);q(e.user,n.groupId);let u=n.notes.trim();if(u.length>t.notesChars)throw new i(`NOTES`);let f=n.receiptData===void 0?void 0:n.receiptData||null;if(f&&f!==r&&(ie(f,J(e)),e.db.usedBytes()-(r?.length??0)+f.length>s(o()).budgetBytes))throw new i(`VAULT_FULL`);return{type:n.type,currency:n.currency,categoryId:n.categoryId,groupId:n.groupId,date:n.date,amountMinor:a,notes:u,receiptData:f}}function X(e){return{type:e.type,amountMinor:Number(e.amountMinor),currency:e.currency,date:e.date,categoryId:Number(e.categoryId),groupId:Number(e.groupId),notes:e.notes??null}}var Z=`SELECT type, amount_minor, currency, transaction_date, category_id, group_id, notes, user_id
  FROM transactions WHERE id = ?`;function Q(e){return X({type:e.type,amountMinor:e.amount_minor,currency:e.currency,date:e.transaction_date,categoryId:e.category_id,groupId:e.group_id,notes:e.notes})}var ae=`SELECT
  t.id, t.type, t.amount_minor, t.currency, t.category_id, t.user_id, t.group_id,
  t.transaction_date, t.notes, t.receipt_data IS NOT NULL AS has_receipt, t.created_at, t.updated_at,
  c.name_en, c.name_uz_latn, c.name_uz_cyrl, c.name_ru,
  u.email AS user_email, g.name AS group_name
 FROM transactions t
 JOIN categories c ON c.id = t.category_id
 JOIN users u ON u.id = t.user_id
 JOIN groups g ON g.id = t.group_id`;function $(e,t,r=`ALL`){if(!p(e.user,m.READ_TRANSACTIONS))throw new n;let i=V(e.user);return e.db.query(`${ae}
     WHERE t.transaction_date >= ? AND t.transaction_date <= ?
       AND ${i.sql}
       AND (? = 'ALL' OR t.type = ?)
     ORDER BY t.transaction_date DESC, t.created_at DESC`,[t.start,t.end,...i.params,r,r]).map(W)}function oe(e,t){if(!p(e.user,m.READ_TRANSACTIONS))throw new n;let r=e.db.queryOne(`SELECT group_id, receipt_data FROM transactions WHERE id = ?`,[t]);if(!r)throw new i(`REQUIRED`);return q(e.user,Number(r.group_id)),r.receipt_data==null?null:String(r.receipt_data)}function se(e,t){if(!p(e.user,m.CREATE_TRANSACTION))throw new n;let r=Y(e,t),i=crypto.randomUUID(),a=new Date().toISOString();return e.db.withTransaction(()=>{e.db.exec(`INSERT INTO transactions (
         id, type, amount_minor, currency, category_id, user_id, group_id, transaction_date, notes, receipt_data, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,[i,r.type,r.amountMinor,r.currency,r.categoryId,e.user.id,r.groupId,r.date,r.notes||null,r.receiptData??null,a,a]),g(e.db,e.user.id,`TRANSACTION_CREATED`,`transaction`,i,X(r))}),i}function ce(e,t,r){if(!p(e.user,m.UPDATE_TRANSACTION))throw new n;let a=e.db.queryOne(Z,[t]);if(!a)throw new i(`REQUIRED`);q(e.user,Number(a.group_id));let o=r.receiptData?e.db.queryValue(`SELECT receipt_data FROM transactions WHERE id = ?`,[t]):null,s=Y(e,r,o==null?null:String(o));e.db.withTransaction(()=>{e.db.exec(`UPDATE transactions
       SET type = ?, amount_minor = ?, currency = ?, category_id = ?, group_id = ?, transaction_date = ?,
           notes = ?, updated_at = ?
       WHERE id = ?`,[s.type,s.amountMinor,s.currency,s.categoryId,s.groupId,s.date,s.notes||null,new Date().toISOString(),t]),s.receiptData!==void 0&&(e.db.exec(`UPDATE transactions SET receipt_data = NULL WHERE id = ?`,[t]),s.receiptData&&e.db.exec(`UPDATE transactions SET receipt_data = ? WHERE id = ?`,[s.receiptData,t])),g(e.db,e.user.id,`TRANSACTION_UPDATED`,`transaction`,t,{before:Q(a),after:X(s)})})}function le(e,t){if(!p(e.user,m.DELETE_TRANSACTION))throw new n;let r=e.db.queryOne(Z,[t]);if(!r)throw new i(`REQUIRED`);q(e.user,Number(r.group_id)),e.db.withTransaction(()=>{g(e.db,e.user.id,`TRANSACTION_DELETED`,`transaction`,t,{...Q(r),userId:r.user_id}),e.db.exec(`DELETE FROM transactions WHERE id = ?`,[t])})}function ue(e,t){let n=V(e);if(t==null)return n;if(!Number.isSafeInteger(t)||t<=0)throw new i(`GROUP`);return q(e,t),{sql:`(${n.sql}) AND t.group_id = ?`,params:[...n.params,t]}}function de(e,t,r,i=null){if(!p(e.user,m.READ_DASHBOARD))throw new n;let a=ue(e.user,i),o=e.currency,s=e.db.queryOne(`SELECT
       COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN t.amount_minor END), 0) AS income,
       COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount_minor END), 0) AS expense
     FROM transactions t
     WHERE t.transaction_date >= ? AND t.transaction_date <= ?
       AND t.currency = ?
       AND ${a.sql}`,[t.start,t.end,o,...a.params]),l=Number(s?.income??0),d=Number(s?.expense??0),h=e.db.query(`SELECT substr(t.transaction_date, 1, 7) AS month, t.type AS type, SUM(t.amount_minor) AS total
     FROM transactions t
     WHERE t.transaction_date >= ? AND t.transaction_date <= ?
       AND t.currency = ?
       AND ${a.sql}
     GROUP BY month, t.type
     ORDER BY month`,[t.start,t.end,o,...a.params]),g=c(t.start,t.end),_=g.map(e=>{let t=h.find(t=>t.month===e&&t.type===`INCOME`);return Number(t?.total??0)}),v=g.map(e=>{let t=h.find(t=>t.month===e&&t.type===`EXPENSE`);return Number(t?.total??0)}),y=r===`uz-Latn`?`c.name_uz_latn`:r===`uz-Cyrl`?`c.name_uz_cyrl`:r===`ru`?`c.name_ru`:`c.name_en`,b=e.db.query(`SELECT ${y} AS label, SUM(t.amount_minor) AS total
       FROM transactions t
       JOIN categories c ON c.id = t.category_id
       WHERE t.type = 'EXPENSE'
         AND t.transaction_date >= ? AND t.transaction_date <= ?
         AND t.currency = ?
         AND ${a.sql}
       GROUP BY c.id
       ORDER BY total DESC`,[t.start,t.end,o,...a.params]).map(e=>({label:String(e.label),total:Number(e.total)})),x=e.db.query(`SELECT t.transaction_date AS date, SUM(t.amount_minor) AS total
       FROM transactions t
       WHERE t.type = 'EXPENSE'
         AND t.transaction_date >= ? AND t.transaction_date <= ?
         AND t.currency = ?
         AND ${a.sql}
       GROUP BY t.transaction_date
       ORDER BY t.transaction_date`,[t.start,t.end,o,...a.params]).map(e=>({date:String(e.date),total:Number(e.total)})),S=f(e.user)&&i==null?`group`:`user`,C=S===`group`?e.db.query(`SELECT g.name AS label, SUM(t.amount_minor) AS total
           FROM transactions t
           JOIN groups g ON g.id = t.group_id
           WHERE t.type = 'EXPENSE'
             AND t.transaction_date >= ? AND t.transaction_date <= ?
             AND t.currency = ?
             AND ${a.sql}
           GROUP BY g.id
           ORDER BY total DESC`,[t.start,t.end,o,...a.params]):e.db.query(`SELECT u.email AS label, SUM(t.amount_minor) AS total
           FROM transactions t
           JOIN users u ON u.id = t.user_id
           WHERE t.type = 'EXPENSE'
             AND t.transaction_date >= ? AND t.transaction_date <= ?
             AND t.currency = ?
             AND ${a.sql}
           GROUP BY u.id
           ORDER BY total DESC`,[t.start,t.end,o,...a.params]),w=e.db.query(`SELECT t.currency AS currency,
         COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN t.amount_minor END), 0) AS income,
         COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount_minor END), 0) AS expense
       FROM transactions t
       WHERE t.transaction_date >= ? AND t.transaction_date <= ?
         AND t.currency <> ?
         AND ${a.sql}
       GROUP BY t.currency
       ORDER BY t.currency`,[t.start,t.end,o,...a.params]).map(e=>({currency:String(e.currency),income:Number(e.income),expense:Number(e.expense)}));return{income:l,expense:d,net:l-d,savingsRate:l>0?u(l-d,l,1):0,months:g,incomeByMonth:_,expenseByMonth:v,categories:b,trend:x,breakdown:C.map(e=>({label:String(e.label),total:Number(e.total)})),breakdownMode:S,otherCurrencies:w}}export{ee as _,$ as a,J as c,v as d,L as f,R as g,z as h,K as i,V as l,P as m,se as n,de as o,B as p,le as r,oe as s,G as t,ce as u,F as v,N as y};