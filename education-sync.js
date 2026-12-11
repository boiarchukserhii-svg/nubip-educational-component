import {initializeApp} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut}
  from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {getFirestore, collection, doc, getDocFromServer, getDocsFromServer, onSnapshot, runTransaction, serverTimestamp}
  from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyD31tDnw_aN7q18BivKNSadcAEeU9MWXPs",
  authDomain: "aspiranty-nubip.firebaseapp.com",
  projectId: "aspiranty-nubip",
  appId: "1:1049436939866:web:b17f49810668d3cec85a63"
}, "nubip-education");
const auth = getAuth(app);
const db = getFirestore(app);
const owner = "boiarchuk.serhii@gmail.com";
const maxBytes = 850000;

export const observe = callback => onAuthStateChanged(auth, callback);
export const exit = () => signOut(auth);
export const isOwner = user => Boolean(user?.emailVerified && user.email === owner
  && user.providerData.some(provider => provider.providerId === "google.com"));

export async function enter() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: "select_account"});
  await signInWithPopup(auth, provider);
}

function accountDocument(user) {
  if (auth.currentUser?.uid !== user.uid || !isOwner(user)) {
    throw Error("Увійдіть під Google-акаунтом власника.");
  }
  return doc(db, "nubipEducation", user.uid);
}

function read(snapshot) {
  if (!snapshot.exists()) return {revision: 0, records: {}};
  const {revision, content} = snapshot.data();
  const records = JSON.parse(content);
  if (!Number.isSafeInteger(revision) || revision < 1 || !records
      || typeof records !== "object" || Array.isArray(records)) {
    throw Error("Не вдалося прочитати дані облікового запису.");
  }
  return {revision, records};
}

export async function reload(user) {
  return read(await getDocFromServer(accountDocument(user)));
}

export function watch(user, receive, fail) {
  return onSnapshot(accountDocument(user), {includeMetadataChanges: true}, snapshot => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    try { receive(read(snapshot)); } catch (error) { fail(error); }
  }, fail);
}

export function watchRegistry(user, receive, fail) {
  accountDocument(user);
  const registry = collection(db, "workspaces", "aspirantura-nubip", "registry");
  return onSnapshot(registry, {includeMetadataChanges: true}, snapshot => {
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    try {
      const documents = new Map(snapshot.docs.map(item => [item.id, item.data()]));
      const meta = documents.get("meta");
      if (!meta && documents.size === 0) {
        receive([],0);
        return;
      }
      if (!Number.isSafeInteger(meta?.revision) || meta.revision < 1
          || !Number.isInteger(meta.count) || meta.count < 0 || meta.count > 32) {
        throw Error("Не вдалося прочитати реєстр аспірантів.");
      }
      const cards = [];
      for (let index = 0; index < meta.count; index++) {
        const part = documents.get("part-" + index);
        if (part?.revision !== meta.revision || typeof part.data !== "string") {
          throw Error("Реєстр аспірантів отримано не повністю.");
        }
        const rows = JSON.parse(part.data);
        if (!Array.isArray(rows)) throw Error("Некоректні дані реєстру аспірантів.");
        cards.push(...rows);
      }
      receive(cards,meta.revision);
    } catch (error) { fail(error); }
  }, fail);
}

export async function save(user, expectedRevision, records) {
  const ref = accountDocument(user);
  const content = JSON.stringify(records);
  if (new TextEncoder().encode(content).length > maxBytes) {
    throw Error("Дані перевищують допустимий розмір хмарного сховища.");
  }
  const revision = expectedRevision + 1;
  await runTransaction(db, async transaction => {
    const previous = read(await transaction.get(ref));
    if (previous.revision !== expectedRevision) {
      throw Error("Дані вже змінилися в іншому сеансі. Відкрийте форму знову.");
    }
    transaction.set(ref, {revision, content});
  });
  return {revision, records};
}

function ratingApprovals(user) {
  return collection(accountDocument(user), "ratingApprovals");
}

function readRatingApprovals(snapshot) {
  return new Set(snapshot.docs.map(record => record.data().id));
}

export function watchRatingApprovals(user, receive, fail) {
  return onSnapshot(ratingApprovals(user), {includeMetadataChanges: true}, snapshot => {
    if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) {
      receive(readRatingApprovals(snapshot));
    }
  }, fail);
}

export async function approveRating(user, id) {
  const entries = ratingApprovals(user);
  const bytes = new TextEncoder().encode(id);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
  const ref = doc(entries, key);
  await runTransaction(db, async transaction => {
    const previous = await transaction.get(ref);
    if (!previous.exists()) transaction.set(ref, {id});
    else if (previous.data().id !== id) throw Error("Не збігається ідентифікатор затвердження.");
  });
}

export async function migrateRatingApprovals(user, ids) {
  for (let start = 0; start < ids.length; start += 12) {
    await Promise.all(ids.slice(start, start + 12).map(id => approveRating(user, id)));
  }
  const migrated = readRatingApprovals(await getDocsFromServer(ratingApprovals(user)));
  if (!ids.every(id => migrated.has(id))) throw Error("Сервер не підтвердив усі затвердження.");
  return migrated;
}

const pilotCollection = () => collection(db,"nubipEducationViewerPilot","workspace","snapshot");
const educationViewers = new Set([
  "certification_dep@nubip.edu.ua",
  "a.m.omelian@gmail.com",
  "aspirantura@nubip.edu.ua",
  "igor828282i@gmail.com",
  "kulakova.luyda@gmail.com",
  "nadia.minyaylo@nubip.edu.ua",
  "viktoriia_holik@nubip.edu.ua"
]);
export const isPilotViewer = user => Boolean(user?.emailVerified && educationViewers.has(user.email)
  && user.providerData.some(provider => provider.providerId === "google.com"));
export const canRecordReporting = user => isPilotViewer(user)&&user.email==="aspirantura@nubip.edu.ua";
const reportingChecks = () => collection(db,"nubipReporting","2026-12","checks");
export function watchReportingChecks(user,receive,fail){
  if(!isOwner(user)&&!isPilotViewer(user))throw Error("Немає доступу до звітування.");
  return onSnapshot(reportingChecks(),{includeMetadataChanges:true},snapshot=>{
    if(!snapshot.metadata.fromCache&&!snapshot.metadata.hasPendingWrites)
      receive(Object.fromEntries(snapshot.docs.map(entry=>[entry.id,entry.data()])));
  },fail);
}
export async function saveReportingCheck(user,id,expected,next){
  if(auth.currentUser?.uid!==user.uid||(!isOwner(user)&&!canRecordReporting(user)))throw Error("Немає доступу до внесення позначок.");
  const ref=doc(reportingChecks(),String(id));
  return runTransaction(db,async tx=>{
    const current=(await tx.get(ref)).data();
    if(Boolean(current)!==Boolean(expected)||current&&(current.received!==expected.received||current.continued!==expected.continued||current.override!==expected.override))
      throw Error("Картку вже змінили в іншому сеансі. Відкрийте список знову.");
    if(!isOwner(user)&&((current?.received&&!next.received)||(current?.continued&&!next.continued)))
      throw Error("Збережені позначки може виправити лише власник.");
    const saved={...next,override:isOwner(user)||Boolean(current?.override)};
    tx.set(ref,saved);
    return saved;
  });
}

export function watchPilot(user,receive,fail) {
  if (auth.currentUser?.uid !== user.uid || !isPilotViewer(user)) throw Error("Немає доступу до перегляду.");
  return onSnapshot(pilotCollection(),{includeMetadataChanges:true},snapshot=>{
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
    try {
      const docs=new Map(snapshot.docs.map(item=>[item.id,item.data()]));
      const meta=docs.get("meta");
      if (!meta) throw Error("Робочі дані для перегляду ще не опубліковано.");
      const state=read({exists:()=>true,data:()=>meta});
      if(!Number.isInteger(meta.count)||meta.count<0||meta.count>32)throw Error("Некоректний обсяг реєстру.");
      const cards=[];
      for(let index=0;index<meta.count;index++){
        const part=docs.get("part-"+index);
        if(part?.revision!==meta.revision||typeof part.data!=="string")throw Error("Реєстр отримано не повністю.");
        const rows=JSON.parse(part.data);
        if(!Array.isArray(rows))throw Error("Некоректні дані реєстру.");
        cards.push(...rows);
      }
      receive(state,cards);
    } catch(error){fail(error);}
  },fail);
}

export async function publishPilot(user,sourceRevision,registryRevision,records,cards) {
  const source=accountDocument(user), group=pilotCollection(), metaRef=doc(group,"meta");
  const content=JSON.stringify(records), encoder=new TextEncoder();
  if(encoder.encode(content).length>maxBytes)throw Error("Робочі дані перевищують обсяг сховища перегляду.");
  const parts=[];
  let pending=[],bytes=2;
  for(const card of cards){
    const item=JSON.stringify(card), size=encoder.encode(item).length+1;
    if(size+2>maxBytes)throw Error("Картка перевищує обсяг сховища перегляду.");
    if(bytes+size>maxBytes){parts.push("["+pending.join(",")+"]");pending=[];bytes=2;}
    pending.push(item);bytes+=size;
  }
  if(pending.length)parts.push("["+pending.join(",")+"]");
  if(parts.length>32)throw Error("Реєстр перевищує обсяг сховища перегляду.");
  await runTransaction(db,async tx=>{
    const registryRef=doc(db,"workspaces","aspirantura-nubip","registry","meta");
    const [sourceSnapshot,registrySnapshot,meta]=await Promise.all([tx.get(source),tx.get(registryRef),tx.get(metaRef)]);
    if((sourceSnapshot.data()?.revision??0)!==sourceRevision||(registrySnapshot.data()?.revision??0)!==registryRevision)return;
    const previous=meta.data();
    if(previous?.sourceRevision===sourceRevision&&previous.registryRevision===registryRevision&&previous.schema===1)return;
    const revision=(previous?.revision??0)+1;
    tx.set(metaRef,{revision,sourceRevision,registryRevision,schema:1,content,count:parts.length});
    parts.forEach((data,index)=>tx.set(doc(group,"part-"+index),{revision,data}));
    for(let index=parts.length;index<(previous?.count??0);index++)tx.delete(doc(group,"part-"+index));
  });
}


export async function withdrawDefense(user, council, date, reason) {
  accountDocument(user);
  const status = doc(db, "nubipDefenseWithdrawals", council);
  const audit = doc(db, "nubipDefenseWithdrawalAudit", council);
  return runTransaction(db, async transaction => {
    if ((await transaction.get(status)).exists()) return;
    transaction.set(status, {status: "withdrawn"});
    transaction.set(audit, {date, reason, createdAt: serverTimestamp()});
  });
}

export async function readDefenseWithdrawal(user, council) {
  accountDocument(user);
  const snapshot = await getDocFromServer(doc(db, "nubipDefenseWithdrawalAudit", council));
  return snapshot.exists() ? snapshot.data() : null;
}
