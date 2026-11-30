/* TR Accounts Cloud: Gmail sign-in, automatic sync, and conflict-safe uploads. */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, reauthenticateWithPopup, reauthenticateWithCredential, deleteUser, setPersistence, browserLocalPersistence, signInWithCredential } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, serverTimestamp, runTransaction, collection, getDocs, deleteDoc, writeBatch, deleteField, arrayUnion, updateDoc } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const btn=document.getElementById("cloudSetup"),notice=document.getElementById("moduleNotice");document.getElementById("profileGmailLogin")?.addEventListener("click",()=>btn?.click());
const loginGate=document.getElementById("trLoginGate"),loginStatus=document.getElementById("trLoginStatus"),googleLoginBtn=document.getElementById("trGoogleLogin");function loginMsg(s){if(loginStatus)loginStatus.textContent=s;}function showLoginGate(show){if(loginGate)loginGate.style.display=show?"flex":"none";if(show){document.querySelector(".app").style.display="none";document.querySelector(".nav").style.display="none";}}

const missing=!firebaseConfig||Object.values(firebaseConfig).some(v=>!v||String(v).includes("YOUR_"));
let auth,db,currentUser=null,syncing=false,timer,lastCloudJSON=null,conflictPaused=false,authReadyResolve,authReady=new Promise(resolve=>authReadyResolve=resolve);
async function waitForAuthUser(timeout=5000){if(auth?.currentUser)return auth.currentUser;await Promise.race([authReady,new Promise(resolve=>setTimeout(resolve,timeout))]);return auth?.currentUser||currentUser||null;}
function status(msg){if(notice)notice.textContent=msg;if(btn)btn.textContent=currentUser?"Gmail Logout":"Gmail Login";const pb=document.getElementById("profileGmailLogin");if(pb)pb.textContent=currentUser?"🚪 Gmail Logout":"📧 Gmail Login";}
function jsonData(d){return JSON.stringify(d||{});}
window.TRAccountsLogout=async()=>{if(!auth)throw new Error("Authentication is not initialized.");if(auth.currentUser)await signOut(auth);currentUser=null;status("Logged out. Local account data is kept on this device.");return true;};
const APPROVED_OWNER_KEY="tr_accounts_approved_owner_uid_v1",PENDING_OWNER_KEY="tr_accounts_pending_owner_uid_v1";
async function resolveCloudOwnerUid(user=auth?.currentUser||currentUser){
 if(!user?.uid)throw new Error("Google sign-in is required.");
 const approved=String(localStorage.getItem(APPROVED_OWNER_KEY)||"").trim();
 if(approved&&approved!==user.uid){
  try{
   const ownerSnap=await getDoc(doc(db,"trAccountsUsers",approved));
   if(ownerSnap.exists()&&Array.isArray(ownerSnap.data().approvedDevices)&&ownerSnap.data().approvedDevices.includes(user.uid))return approved;
  }catch(e){console.warn("Approved owner access check failed",e);}
  localStorage.removeItem(APPROVED_OWNER_KEY);
  throw new Error("Owner device approval is no longer valid. Request approval again or sync with your own Gmail.");
 }
 const pending=String(localStorage.getItem(PENDING_OWNER_KEY)||"").trim();
 if(pending&&pending!==user.uid){
  const requestSnap=await getDoc(doc(db,"trAccountsUsers",pending,"deviceRequests",user.uid));
  if(requestSnap.exists()){
   const state=requestSnap.data().status;
   if(state==="approved"){
    const ownerSnap=await getDoc(doc(db,"trAccountsUsers",pending));
    if(ownerSnap.exists()&&Array.isArray(ownerSnap.data().approvedDevices)&&ownerSnap.data().approvedDevices.includes(user.uid)){
     localStorage.setItem(APPROVED_OWNER_KEY,pending);localStorage.removeItem(PENDING_OWNER_KEY);return pending;
    }
    throw new Error("Device approval record does not grant cloud access. Ask the owner to review it again.");
   }
   if(state==="rejected"){localStorage.removeItem(PENDING_OWNER_KEY);status("Owner rejected the device request. You can request again.");}
   else if(state==="pending")status("Device approval is pending. Cloud sync remains on your own Gmail until approved.");
  }else localStorage.removeItem(PENDING_OWNER_KEY);
 }
 return user.uid;
}
async function cloudOwnerRef(user=auth?.currentUser||currentUser){return doc(db,"trAccountsUsers",await resolveCloudOwnerUid(user));}
window.TRAccountsRequestDeviceApproval=async ownerUid=>{
 const user=auth?.currentUser;if(!user)throw new Error("Sign in with the requester Gmail first.");
 ownerUid=String(ownerUid||"").trim();if(!ownerUid||ownerUid===user.uid)throw new Error("Enter the owner account UID (not your own UID).");
 const requestRef=doc(db,"trAccountsUsers",ownerUid,"deviceRequests",user.uid),existing=await getDoc(requestRef);
 const state=existing.exists()?existing.data().status:"";
 if(state==="approved")return await window.TRAccountsCheckDeviceApproval(ownerUid);
 if(state==="pending"){localStorage.setItem(PENDING_OWNER_KEY,ownerUid);status("Device approval is already pending. Ask the owner to review it.");return "pending";}
 await setDoc(requestRef,{requesterUid:user.uid,requesterEmail:user.email||"",status:"pending",requestedAt:serverTimestamp()},{merge:true});
 localStorage.setItem(PENDING_OWNER_KEY,ownerUid);
 status("Device approval request sent to the owner UID.");
 return "pending";
};
window.TRAccountsCheckDeviceApproval=async ownerUid=>{
 const user=auth?.currentUser;if(!user)throw new Error("Sign in with the requester Gmail first.");
 ownerUid=String(ownerUid||localStorage.getItem(PENDING_OWNER_KEY)||"").trim();
 if(!ownerUid||ownerUid===user.uid)throw new Error("Enter the other Gmail owner's UID.");
 const requestSnap=await getDoc(doc(db,"trAccountsUsers",ownerUid,"deviceRequests",user.uid));
 if(!requestSnap.exists()){localStorage.removeItem(PENDING_OWNER_KEY);return "not-requested";}
 const state=requestSnap.data().status;
 if(state==="approved"){
  const ownerSnap=await getDoc(doc(db,"trAccountsUsers",ownerUid));
  if(!ownerSnap.exists()||!Array.isArray(ownerSnap.data().approvedDevices)||!ownerSnap.data().approvedDevices.includes(user.uid))throw new Error("Approval request is marked approved but the owner has not granted UID access.");
  localStorage.setItem(APPROVED_OWNER_KEY,ownerUid);localStorage.removeItem(PENDING_OWNER_KEY);status("Owner-approved device access verified.");return "approved";
 }
 if(state==="rejected"){localStorage.removeItem(PENDING_OWNER_KEY);status("Owner rejected the device request. You can request again.");return "rejected";}
 localStorage.setItem(PENDING_OWNER_KEY,ownerUid);status("Device approval is pending.");return "pending";
};
window.TRAccountsDisconnectApprovedOwner=async()=>{
 const user=auth?.currentUser,ownerUid=String(localStorage.getItem(APPROVED_OWNER_KEY)||localStorage.getItem(PENDING_OWNER_KEY)||"").trim(),warnings=[];
 if(user&&ownerUid&&ownerUid!==user.uid){
  try{const ref=doc(db,"trAccountsUsers",ownerUid),snap=await getDoc(ref),approved=snap.exists()?snap.data().approvedDevices||[]:[];if(approved.includes(user.uid))await updateDoc(ref,{approvedDevices:approved.filter(uid=>uid!==user.uid)});}
  catch(e){warnings.push("Server-side device revocation failed: "+(e.message||e));}
  try{await deleteDoc(doc(db,"trAccountsUsers",ownerUid,"deviceRequests",user.uid));}
  catch(e){warnings.push("Owner device-request record could not be removed: "+(e.message||e));}
 }
 localStorage.removeItem(APPROVED_OWNER_KEY);localStorage.removeItem(PENDING_OWNER_KEY);
 status(warnings.length?"Disconnected locally; owner-side cleanup needs attention.":"Disconnected from the owner cloud. Local records remain on this device.");
 return {success:!warnings.length,warnings};
};
window.TRAccountsRevokeApprovedDevice=async requesterUid=>{
 const user=auth?.currentUser;if(!user)throw new Error("Owner Gmail sign-in is required.");
 requesterUid=String(requesterUid||"").trim();if(!requesterUid||requesterUid===user.uid)throw new Error("Enter a different approved device UID.");
 const ref=doc(db,"trAccountsUsers",user.uid),snap=await getDoc(ref),approved=snap.exists()?snap.data().approvedDevices||[]:[];
 if(!approved.includes(requesterUid))throw new Error("That UID is not on the approved-device list.");
 const requestRef=doc(db,"trAccountsUsers",user.uid,"deviceRequests",requesterUid),requestSnap=await getDoc(requestRef),batch=writeBatch(db);
 batch.update(ref,{approvedDevices:approved.filter(uid=>uid!==requesterUid)});
 if(requestSnap.exists())batch.update(requestRef,{status:"rejected",rejectedAt:serverTimestamp()});
 await batch.commit();
 status("Device access revoked. The request is marked rejected so the device can request again.");return true;
};
window.TRAccountsReviewDeviceRequests=async()=>{
 const user=auth?.currentUser;if(!user)throw new Error("Owner Gmail sign-in is required.");
 const requestCol=collection(db,"trAccountsUsers",user.uid,"deviceRequests"),snap=await getDocs(requestCol),rootRef=doc(db,"trAccountsUsers",user.uid),rootSnap=await getDoc(rootRef);
 const approved=rootSnap.exists()&&Array.isArray(rootSnap.data().approvedDevices)?rootSnap.data().approvedDevices:[];
 let reviewed=0;
 for(const item of snap.docs){const data=item.data();if(data.status!=="pending")continue;
  const approve=confirm("Approve this device?\\nGmail: "+(data.requesterEmail||"(not provided)")+"\\nUID: "+data.requesterUid+"\\n\\nOK = approve, Cancel = reject.");
  if(approve){
   if(!approved.includes(data.requesterUid)&&approved.length>=20){alert("Maximum 20 approved devices reached. Revoke one first.");await updateDoc(item.ref,{status:"rejected",rejectedAt:serverTimestamp()});reviewed++;continue;}
   const batch=writeBatch(db);batch.set(rootRef,{approvedDevices:arrayUnion(data.requesterUid)},{merge:true});batch.update(item.ref,{status:"approved",approvedAt:serverTimestamp()});await batch.commit();
   if(!approved.includes(data.requesterUid))approved.push(data.requesterUid);
  }else await updateDoc(item.ref,{status:"rejected",rejectedAt:serverTimestamp()});
  reviewed++;
 }
 status(reviewed?("Reviewed "+reviewed+" device request(s)."):"No pending device requests.");
 return {reviewed,approvedDevices:approved};
};
window.TRAccountsDeleteAccount=async()=>{
 const user=auth?.currentUser;if(!user||!db)return {cloudDeleted:false,authDeleted:false,warnings:["Sign in to the Google account that owns this TR Accounts data."]};
 const warnings=[];let reauthenticated=false,cloudDeleted=false,authDeleted=false;
 const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});
 try{
  if(isNativeApp()){
   const {FirebaseAuthentication}=await import("@capacitor-firebase/authentication");
   const result=await FirebaseAuthentication.signInWithGoogle({skipNativeAuth:false});
   const token=result?.credential?.idToken;if(!token)throw new Error("Google re-authentication token unavailable.");
   await reauthenticateWithCredential(user,GoogleAuthProvider.credential(token));
  }else await reauthenticateWithPopup(user,provider);
  reauthenticated=true;
 }catch(e){warnings.push("Google re-authentication failed; cloud deletion was not attempted: "+(e.message||e));}
 if(reauthenticated){
  const uid=user.uid,approvedOwnerUid=String(localStorage.getItem(APPROVED_OWNER_KEY)||"").trim(),pendingOwnerUid=String(localStorage.getItem(PENDING_OWNER_KEY)||"").trim(),linkedOwnerUid=approvedOwnerUid||pendingOwnerUid,subcollections=["syncEntries","keyRecovery","deviceRequests","cloudBackups"];
  if(linkedOwnerUid&&linkedOwnerUid!==uid){
   if(approvedOwnerUid){try{const ownerRef=doc(db,"trAccountsUsers",linkedOwnerUid),ownerSnap=await getDoc(ownerRef),approved=ownerSnap.exists()?ownerSnap.data().approvedDevices||[]:[];if(approved.includes(uid))await updateDoc(ownerRef,{approvedDevices:approved.filter(deviceUid=>deviceUid!==uid)});}catch(e){warnings.push("Approved-owner UID could not be self-revoked before account deletion: "+(e.message||e));}}
   try{await deleteDoc(doc(db,"trAccountsUsers",linkedOwnerUid,"deviceRequests",uid));}catch(e){warnings.push("Owner device-request record could not be removed during account deletion: "+(e.message||e));}
  }
  let cleanupComplete=true;
  for(const name of subcollections){
   try{
    const snap=await getDocs(collection(db,"trAccountsUsers",uid,name));
    for(let i=0;i<snap.docs.length;i+=400){
     const batch=writeBatch(db);snap.docs.slice(i,i+400).forEach(d=>batch.delete(d.ref));await batch.commit();
    }
   }catch(e){cleanupComplete=false;warnings.push("Firestore subcollection "+name+" could not be fully deleted: "+(e.message||e));}
  }
  if(cleanupComplete){
   try{await deleteDoc(doc(db,"trAccountsUsers",uid));cloudDeleted=true;}
   catch(e){warnings.push("Firestore owner document could not be deleted: "+(e.message||e));}
  }else warnings.push("Firestore owner document was retained because one or more subcollections could not be verified as deleted.");
  if(cloudDeleted){
   try{await deleteUser(user);authDeleted=true;}
   catch(e){warnings.push("Firebase Authentication account could not be deleted: "+(e.message||e));}
  }
 }
 currentUser=null;
 status(cloudDeleted&&authDeleted?"Cloud records and Firebase account deletion verified.": "Cloud deletion is incomplete; local cleanup should still be performed.");
 return {cloudDeleted,authDeleted,reauthenticated,warnings};
};

// Profile fields: Gmail is read-only from Google Auth; other fields are editable.
const PROFILE_KEY="tr_accounts_profile_v1";
const isNativeApp=()=>!!window.Capacitor?.isNativePlatform?.();
async function nativeGoogleSignIn(){const {FirebaseAuthentication}=await import("@capacitor-firebase/authentication");const result=await FirebaseAuthentication.signInWithGoogle({skipNativeAuth:false});const idToken=result?.credential?.idToken;if(!idToken)throw new Error("Google ID token missing. Check Firebase Android SHA-1 and OAuth setup.");await signInWithCredential(auth,GoogleAuthProvider.credential(idToken));}
async function loadProfileLocal(){try{const raw=JSON.parse(localStorage.getItem(PROFILE_KEY)||"{}");if(raw?.format==="TR-PROFILE-LOCAL-1")return await window.TRStorage.decryptObject(raw.envelope)||{};if(raw&&typeof raw==="object"){await saveProfileLocal(raw);return raw;}return {};}catch(e){console.warn("Encrypted profile read failed",e);return {}}}
function fillProfile(p={}){const el=id=>document.getElementById(id);if(el("profileEmail"))el("profileEmail").value=p.email||"";if(el("profileName"))el("profileName").value=p.name||"";if(el("profilePhone"))el("profilePhone").value=p.phone||"";if(el("profileDOB")){el("profileDOB").value=p.dob||"";el("profileDOB").dispatchEvent(new Event("change"));}if(el("profileGender"))el("profileGender").value=p.gender||"";}
function profileFromFields(){const dob=(document.getElementById("profileDOB")?.value||"").trim();let age="";if(dob){const d=new Date(dob+"T00:00:00"),t=new Date();age=t.getFullYear()-d.getFullYear();const m=t.getMonth()-d.getMonth();if(m<0||(m===0&&t.getDate()<d.getDate()))age--;if(age<0||age>120)age="";}const phone=(document.getElementById("profilePhone")?.value||"").trim();return {name:(document.getElementById("profileName")?.value||"").trim(),phone,dob,age:String(age),gender:document.getElementById("profileGender")?.value||""};}
function profileStatus(s){const el=document.getElementById("profileStatus");if(el)el.textContent=s;}
async function saveProfileLocal(p){const envelope=await window.TRStorage.encryptObject(p);localStorage.setItem(PROFILE_KEY,JSON.stringify({format:"TR-PROFILE-LOCAL-1",envelope}));}

const SYNC_COL="syncEntries";
const SYNC_ARRAYS=["people","transactions","recycleBin","businesses","businessTransactions","partners","partnerRecords","customers","suppliers","inventory","sales","purchases","expenses","payments","employees","payroll","cashAccounts","cashTransactions"];
function stableKey(kind,item,index){const raw=item?.id??item?.name??item?.person??item?.partner??item?.business??item?.date??index;return String(raw).replace(/[\\/\\.#$\\[\\]]/g,"_").slice(0,120);}
function entryMap(data){const out={};for(const kind of SYNC_ARRAYS){const arr=Array.isArray(data?.[kind])?data[kind]:[];arr.forEach((item,index)=>{const key=kind+"__"+stableKey(kind,item,index);out[key]={kind,key,item};});}for(const k of ["language","theme"]){out["settings__"+k]={kind:"settings",key:"settings__"+k,item:{[k]:data?.[k]||(k==="language"?"en":"dark")}};}for(const k of ["businessSuiteSettings","settingsByBusiness","cashAccountsByBusiness"]){if(data?.[k]&&typeof data[k]==="object")out["settings__"+k]={kind:"settings",key:"settings__"+k,item:{[k]:data[k]}};}return out;}
const KEY_COL="keyRecovery",KEY_DOC="dataKey";
async function cloudDataKey(ref){const keyRef=doc(ref,KEY_COL,KEY_DOC);let snap=await getDoc(keyRef),raw=snap.exists()?snap.data()?.keyRaw:null;if(!raw){const bytes=crypto.getRandomValues(new Uint8Array(32));raw=btoa(String.fromCharCode(...bytes));await setDoc(keyRef,{keyRaw:raw,createdAt:serverTimestamp(),algorithm:"AES-GCM-256"});snap=await getDoc(keyRef);raw=snap.data()?.keyRaw;}if(!raw)throw new Error("Cloud encryption key record unavailable.");const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));return crypto.subtle.importKey("raw",bytes,{name:"AES-GCM"},false,["encrypt","decrypt"]);}
async function cloudProfileKey(ref){const user=auth?.currentUser;if(!user||user.uid!==ref.id)throw new Error("Only the cloud owner Gmail can access the profile encryption key.");const keyRef=doc(ref,KEY_COL,"profileKey");let snap=await getDoc(keyRef),raw=snap.exists()?snap.data()?.keyRaw:null;if(!raw){const bytes=crypto.getRandomValues(new Uint8Array(32));raw=btoa(String.fromCharCode(...bytes));await setDoc(keyRef,{keyRaw:raw,createdAt:serverTimestamp(),algorithm:"AES-GCM-256-profile-owner-only"});snap=await getDoc(keyRef);raw=snap.data()?.keyRaw;}if(!raw)throw new Error("Owner-only profile encryption key unavailable.");const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));return crypto.subtle.importKey("raw",bytes,{name:"AES-GCM"},false,["encrypt","decrypt"]);}
async function encryptCloudItem(key,item){const iv=crypto.getRandomValues(new Uint8Array(12)),plain=new TextEncoder().encode(JSON.stringify(item)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,plain);return {encrypted:true,iv:btoa(String.fromCharCode(...iv)),payload:btoa(String.fromCharCode(...new Uint8Array(cipher)))};}
window.TRAccountsCloudBackupEncrypt=async payload=>{const user=auth?.currentUser||currentUser;if(!user||!db)return null;const ownerUid=await resolveCloudOwnerUid(user),ref=doc(db,"trAccountsUsers",ownerUid),key=await cloudDataKey(ref),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(payload)));return {app:"TR Accounts",backupFormat:"TR-CLOUD-ENC-1",encryption:"AES-GCM-256",iv:btoa(String.fromCharCode(...iv)),ciphertext:btoa(String.fromCharCode(...new Uint8Array(cipher))),ownerUid,createdAt:new Date().toISOString()};};
window.TRAccountsCloudBackupDecrypt=async envelope=>{const user=await waitForAuthUser();if(!user||!db)throw new Error("Sign in with the Gmail account that owns this backup.");const ownerUid=await resolveCloudOwnerUid(user);if(envelope.ownerUid&&envelope.ownerUid!==ownerUid)throw new Error("This backup belongs to a different Gmail account.");const key=await cloudDataKey(doc(db,"trAccountsUsers",ownerUid)),iv=Uint8Array.from(atob(envelope.iv),c=>c.charCodeAt(0)),cipher=Uint8Array.from(atob(envelope.ciphertext),c=>c.charCodeAt(0)),plain=await crypto.subtle.decrypt({name:"AES-GCM",iv},key,cipher);return JSON.parse(new TextDecoder().decode(plain));};
window.TRAccountsCloudProfileEncrypt=async payload=>{const user=auth?.currentUser||currentUser;if(!user||!db)throw new Error("Owner Gmail sign-in is required.");const ownerUid=await resolveCloudOwnerUid(user);if(ownerUid!==user.uid)throw new Error("Only the owner Gmail can encrypt profile metadata.");const ref=doc(db,"trAccountsUsers",ownerUid),key=await cloudProfileKey(ref),iv=crypto.getRandomValues(new Uint8Array(12)),cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,new TextEncoder().encode(JSON.stringify(payload)));return {app:"TR Accounts",backupFormat:"TR-CLOUD-PROFILE-ENC-1",encryption:"AES-GCM-256-owner-only",iv:btoa(String.fromCharCode(...iv)),ciphertext:btoa(String.fromCharCode(...new Uint8Array(cipher))),ownerUid,createdAt:new Date().toISOString()};};
window.TRAccountsCloudProfileDecrypt=async envelope=>{const user=await waitForAuthUser();if(!user||!db||!envelope)throw new Error("Owner Gmail sign-in is required.");const ownerUid=await resolveCloudOwnerUid(user);if(ownerUid!==user.uid||envelope.ownerUid&&envelope.ownerUid!==user.uid||envelope.backupFormat!=="TR-CLOUD-PROFILE-ENC-1")throw new Error("Owner-only profile envelope or key mismatch.");const key=await cloudProfileKey(doc(db,"trAccountsUsers",ownerUid)),iv=Uint8Array.from(atob(envelope.iv),c=>c.charCodeAt(0)),cipher=Uint8Array.from(atob(envelope.ciphertext),c=>c.charCodeAt(0)),plain=await crypto.subtle.decrypt({name:"AES-GCM",iv},key,cipher);return JSON.parse(new TextDecoder().decode(plain));};
async function buildGoogleBackupPayload(){
 const data=window.TRAccountsCloudData?window.TRAccountsCloudData():null;if(!data)throw new Error("Local account data is not ready.");
 const payload={app:"TR Accounts",version:4,exportedAt:new Date().toISOString(),data,proofFiles:[]};
 const ids=[...new Set([...(data.transactions||[]),...(data.recycleBin||[]),...(data.expenses||[])].map(x=>x?.attachmentId).filter(Boolean))];
 for(const id of ids){try{const item=await window.TRFiles?.getProof(id);if(item?.blob){const bytes=new Uint8Array(await item.blob.arrayBuffer());let binary="";for(const byte of bytes)binary+=String.fromCharCode(byte);payload.proofFiles.push({id,name:item.name||id,type:item.type||item.blob.type||"application/octet-stream",base64:btoa(binary)});}}catch(e){console.warn("Google cloud backup proof skipped",id,e);}}
 return payload;
}
window.TRAccountsBackupToGoogle=async()=>{
 const user=await waitForAuthUser();if(!user||!db)throw new Error("Please sign in with Gmail first.");
 const ownerUid=await resolveCloudOwnerUid(user);if(ownerUid!==user.uid)throw new Error("Only the cloud owner Gmail can create Google backup chunks. Approved devices may sync ledger data.");
 const payload=await buildGoogleBackupPayload(),envelope=await window.TRAccountsCloudBackupEncrypt(payload);
 if(!envelope)throw new Error("Cloud encryption failed; no backup was uploaded.");
 const ref=doc(db,"trAccountsUsers",user.uid),backupId="backup-"+Date.now(),chunkSize=500000,chunks=[];
 for(let i=0;i<envelope.ciphertext.length;i+=chunkSize)chunks.push(envelope.ciphertext.slice(i,i+chunkSize));
 const chunkCol=collection(ref,"cloudBackups");
 for(let i=0;i<chunks.length;i++)await setDoc(doc(chunkCol,backupId+"-"+String(i).padStart(5,"0")),{backupId,index:i,total:chunks.length,chunk:chunks[i],updatedAt:serverTimestamp()});
 const metadata={app:envelope.app,backupFormat:envelope.backupFormat,encryption:envelope.encryption,iv:envelope.iv,ownerUid:envelope.ownerUid,createdAt:envelope.createdAt,backupId,chunkCount:chunks.length,ciphertextLength:envelope.ciphertext.length};
 await setDoc(ref,{cloudBackup:metadata,cloudBackupUpdatedAt:serverTimestamp(),cloudBackupVersion:4},{merge:true});
 const verify=await getDoc(ref),saved=verify.exists()?verify.data().cloudBackup:null;
 if(!saved||saved.backupId!==backupId||saved.chunkCount!==chunks.length||saved.ownerUid!==user.uid)throw new Error("Google backup metadata verification failed.");
 const verifiedChunks=await getDocs(collection(ref,"cloudBackups"));const found=verifiedChunks.docs.filter(d=>d.data()?.backupId===backupId);
 if(found.length!==chunks.length)throw new Error("Google backup verification failed: uploaded chunks are missing.");
 return {ok:true,proofFiles:payload.proofFiles.length,proofTotal:payload.proofFiles.length,exportedAt:payload.exportedAt};
};
window.TRAccountsRestoreFromGoogle=async()=>{
 const user=await waitForAuthUser();if(!user||!db)throw new Error("Please sign in with Gmail first.");
 const ownerUid=await resolveCloudOwnerUid(user);if(ownerUid!==user.uid)throw new Error("Only the cloud owner Gmail can restore Google backup chunks. Approved devices may sync ledger data.");
 const ref=doc(db,"trAccountsUsers",ownerUid),snap=await getDoc(ref);if(!snap.exists()||!snap.data().cloudBackup)throw new Error("No Google Cloud backup found for this Gmail account.");
 const meta=snap.data().cloudBackup;let envelope=meta;
 if(meta.backupId&&meta.chunkCount){const q=await getDocs(collection(ref,"cloudBackups")),pieces=q.docs.map(d=>d.data()).filter(d=>d.backupId===meta.backupId).sort((a,b)=>a.index-b.index);if(pieces.length!==meta.chunkCount)throw new Error("Google backup is incomplete: expected "+meta.chunkCount+" encrypted chunks, found "+pieces.length+".");envelope={...meta,ciphertext:pieces.map(p=>p.chunk).join("")};if(envelope.ciphertext.length!==meta.ciphertextLength)throw new Error("Google backup chunk verification failed.");}
 const payload=await window.TRAccountsCloudBackupDecrypt(envelope);
 if(!payload?.data||!Array.isArray(payload.data.people)||!Array.isArray(payload.data.transactions))throw new Error("Google backup data format is invalid.");
 if(window.TRFiles&&Array.isArray(payload.proofFiles)){for(const proof of payload.proofFiles){try{const bytes=Uint8Array.from(atob(proof.base64||""),c=>c.charCodeAt(0));const file=new File([bytes],proof.name||proof.id,{type:proof.type||"application/octet-stream"});await window.TRFiles.saveProof(proof.id,file);}catch(e){console.warn("Google backup proof restore skipped",proof.id,e);}}}
 if(window.TRAccountsApplyCloudData)window.TRAccountsApplyCloudData({...payload.data,pinHash:"",recoveryHash:""});
 return {ok:true,exportedAt:payload.exportedAt,proofFiles:(payload.proofFiles||[]).length};
};
async function decryptCloudItem(key,record){if(!record?.encrypted)return record?.item;const iv=Uint8Array.from(atob(record.iv),c=>c.charCodeAt(0)),cipher=Uint8Array.from(atob(record.payload),c=>c.charCodeAt(0)),plain=await crypto.subtle.decrypt({name:"AES-GCM",iv},key,cipher);return JSON.parse(new TextDecoder().decode(plain));}
async function getEntryDocs(ref){const q=await getDocs(collection(ref,SYNC_COL)),key=await cloudDataKey(ref),out={};for(const s of q.docs){const raw=s.data();out[s.id]={...raw,item:raw.deleted?null:await decryptCloudItem(key,raw)};}return out;}
async function writeEntrySet(ref,data){const entries=entryMap(data),remote=await getEntryDocs(ref),key=await cloudDataKey(ref);for(const [entryId,val] of Object.entries(entries)){const old=remote[entryId];if(!old||!old.encrypted||jsonData(old.item)!==jsonData(val.item)||old.deleted){const encrypted=await encryptCloudItem(key,val.item);await setDoc(doc(ref,SYNC_COL,entryId),{kind:val.kind,...encrypted,deleted:false,updatedAt:serverTimestamp()});}}for(const [entryId,old] of Object.entries(remote)){if(!entries[entryId]&&!old.deleted)await setDoc(doc(ref,SYNC_COL,entryId),{kind:old.kind,deleted:true,updatedAt:serverTimestamp()});}return entries;}
function rebuildFromDocs(docs){const data={people:[],transactions:[],recycleBin:[],businesses:[],businessTransactions:[],partners:[],partnerRecords:[],customers:[],suppliers:[],inventory:[],sales:[],purchases:[],expenses:[],employees:[],cashAccounts:[],cashTransactions:[],payments:[],payroll:[],businessSuiteSettings:{},language:"en",theme:"dark"};for(const docData of Object.values(docs)){if(!docData||docData.deleted||!docData.item)continue;if(docData.kind==="settings"){if(docData.item.language)data.language=docData.item.language;if(docData.item.theme)data.theme=docData.item.theme;for(const k of ["businessSuiteSettings","settingsByBusiness","cashAccountsByBusiness"])if(docData.item[k])data[k]=docData.item[k];}else if(SYNC_ARRAYS.includes(docData.kind))data[docData.kind].push(docData.item);}return data;}
function mergeDatasets(local,remote,remoteDocs={}){const out={...remote};const tombstones=new Set(Object.entries(remoteDocs).filter(([,d])=>d?.deleted).map(([key])=>key));for(const kind of SYNC_ARRAYS){const map=new Map();for(const item of (remote[kind]||[]))map.set(stableKey(kind,item),item);for(const item of (local[kind]||[])){const fullKey=kind+"__"+stableKey(kind,item);if(tombstones.has(fullKey))continue;const key=stableKey(kind,item),existing=map.get(key);if(!existing){map.set(key,item);continue;}if(jsonData(existing)===jsonData(item))continue;const conflictId="sync-conflict-"+kind+"-"+key;const copy={...item,id:conflictId,syncConflict:true,syncConflictOf:existing.id??key};map.set(conflictId,copy);}out[kind]=Array.from(map.values());}out.language=local.language||remote.language||"en";out.theme=local.theme||remote.theme||"dark";for(const k of ["businessSuiteSettings","settingsByBusiness","cashAccountsByBusiness"]){out[k]={...(remote[k]||{}),...(local[k]||{})};}return out;}
async function migrateLegacy(ref,legacy){
 if(!legacy||!SYNC_ARRAYS.some(k=>Array.isArray(legacy[k])))return;
 // Only the owner can remove the old root-level plaintext record. Approved devices
 // may sync encrypted entries but must not migrate/delete the legacy root document.
 if(!currentUser||currentUser.uid!==ref.id){status("Legacy cloud data needs migration from the owner Gmail before plaintext root cleanup can be verified.");return;}
 const entries=entryMap(legacy),existing=await getEntryDocs(ref),key=await cloudDataKey(ref),created=[];
 // Preserve current cloud entries and tombstones; add only missing legacy records.
 for(const [entryId,val] of Object.entries(entries)){
  if(existing[entryId])continue;
  const encrypted=await encryptCloudItem(key,val.item);
  await setDoc(doc(ref,SYNC_COL,entryId),{kind:val.kind,...encrypted,deleted:false,updatedAt:serverTimestamp()});
  created.push(entryId);
 }
 const verified=await getEntryDocs(ref);
 for(const entryId of created){const record=verified[entryId],expected=entries[entryId];if(!record||record.deleted||jsonData(record.item)!==jsonData(expected.item))throw new Error("Legacy migration verification failed for "+entryId);}
 const parent=await getDoc(ref);
 if(parent.exists()&&Object.prototype.hasOwnProperty.call(parent.data(),"data")){
  await setDoc(ref,{data:deleteField(),updatedAt:serverTimestamp()},{merge:true});
  const check=await getDoc(ref);
  if(check.exists()&&Object.prototype.hasOwnProperty.call(check.data(),"data"))throw new Error("Legacy plaintext root data removal could not be verified.");
  status("Legacy cloud data migrated to encrypted entries and plaintext root field removed.");
 }
}
async function verifyEntrySet(ref,entries,beforeDocs={}){
 const actual=await getEntryDocs(ref);let verified=0;
 for(const [entryId,val] of Object.entries(entries)){
  const record=actual[entryId];
  if(!record||record.deleted||jsonData(record.item)!==jsonData(val.item))throw new Error("Cloud verification failed for "+entryId);
  verified++;
 }
 for(const [entryId,old] of Object.entries(beforeDocs)){
  if(!entries[entryId]&&!old.deleted&&(!actual[entryId]||!actual[entryId].deleted))throw new Error("Cloud deletion verification failed for "+entryId);
 }
 return verified;
}
async function syncData(){
 currentUser=await waitForAuthUser();if(window.TRBusinessReady&&!(await window.TRBusinessReady)){status("Business Suite encrypted local storage is unavailable; cloud sync paused.");return false;}if(!currentUser||syncing||!window.TRAccountsCloudData)return false;
 syncing=true;status("Restoring and syncing…");
 try{
  const ref=await cloudOwnerRef(currentUser),snap=await getDoc(ref),local=window.TRAccountsCloudData();
  if(snap.exists())await migrateLegacy(ref,snap.data().data);
  const remoteDocs=await getEntryDocs(ref),remote=rebuildFromDocs(remoteDocs),merged=mergeDatasets(local,remote,remoteDocs);
  if(Object.keys(remoteDocs).length){window.TRStorage?.unlockAfterRestore?.();window.dispatchEvent(new CustomEvent("tr-accounts-load-cloud",{detail:merged}));}
  const entries=entryMap(merged);await writeEntrySet(ref,merged);const verifiedCount=await verifyEntrySet(ref,entries,remoteDocs);
  lastCloudJSON=jsonData(merged);if(window.TRStorage?.autoBackup)await window.TRStorage.autoBackup(true);
  let googleBackupStatus="";if(ref.id!==currentUser.uid){googleBackupStatus="; Google backup is owner-only on approved devices";}else try{await window.TRAccountsBackupToGoogle();googleBackupStatus=" + Google backup verified";}catch(backupErr){console.warn("Google cloud backup after sync failed",backupErr);googleBackupStatus="; Google backup failed";}
  status("Cloud: sync verified — "+verifiedCount+" entries"+googleBackupStatus);return true;
 }catch(err){console.error("Cloud sync:",err);status("Cloud sync failed ("+(err.code||"error")+"): "+(err.message||"Unknown error").slice(0,140)+" — local data remains safe.");return false;}
 finally{syncing=false;}
}
async function guardedUpload(){
 currentUser=await waitForAuthUser();if(window.TRBusinessReady&&!(await window.TRBusinessReady)){status("Business Suite encrypted local storage is unavailable; cloud upload paused.");return false;}if(!currentUser||!window.TRAccountsCloudData){status("Gmail login session not detected. Tap Gmail Login again.");return false;}
 const local=window.TRAccountsCloudData(),localCount=SYNC_ARRAYS.reduce((n,k)=>n+(Array.isArray(local?.[k])?local[k].length:0),0);
 if(localCount===0)return syncData();
 if(syncing)return false;syncing=true;
 try{
  const ref=await cloudOwnerRef(currentUser),beforeDocs=await getEntryDocs(ref),entries=entryMap(local);
  await writeEntrySet(ref,local);const verifiedCount=await verifyEntrySet(ref,entries,beforeDocs);
  lastCloudJSON=jsonData(local);if(window.TRStorage?.autoBackup)await window.TRStorage.autoBackup(true);
  let googleBackupStatus="";if(ref.id!==currentUser.uid){googleBackupStatus="; Google backup is owner-only on approved devices";}else try{await window.TRAccountsBackupToGoogle();googleBackupStatus=" + Google backup verified";}catch(backupErr){console.warn("Google cloud backup after upload failed",backupErr);googleBackupStatus="; Google backup failed";}
  status("Cloud: upload verified — "+verifiedCount+" entries"+googleBackupStatus);return true;
 }catch(err){console.error("Entry sync:",err);status("Cloud sync failed ("+(err.code||"error")+"): "+(err.message||"Unknown error").slice(0,140)+" — local data remains safe.");return false;}
 finally{syncing=false;}
}
document.getElementById("profileSave")?.addEventListener("click",async()=>{const p=profileFromFields(),email=auth?.currentUser?.email||document.getElementById("profileEmail")?.value||"";if(p.age&&!/^\d+$/.test(p.age)||Number(p.age)>120){profileStatus("Please enter a valid age.");return;}p.email=email;await saveProfileLocal(p);const user=auth?.currentUser;if(user&&db){try{const targetRef=await cloudOwnerRef(user);if(targetRef.id!==user.uid){profileStatus("Profile saved locally. Only the cloud owner Gmail can update shared profile metadata.");return;}const encrypted=await window.TRAccountsCloudProfileEncrypt({kind:"profile",profile:{name:p.name,phone:p.phone,phoneVerified:!!p.phoneVerified,dob:p.dob,age:p.age,gender:p.gender,email:user.email||""}});await setDoc(targetRef,{profileEncrypted:encrypted,profileUpdatedAt:serverTimestamp(),profile:deleteField()},{merge:true});profileStatus("Encrypted profile saved locally and to Google account.");}catch(e){console.error(e);profileStatus("Saved locally. Encrypted cloud profile update failed.");}}else profileStatus("Encrypted profile saved on this device. Sign in to sync profile.");});
if(missing){status("Firebase configuration is missing. Data remains on this device.");const regDone=(()=>{try{return !!JSON.parse(localStorage.getItem("tr_accounts_registration_v1")||"{}").completed}catch{return false}})();const splash=document.getElementById("trSplash");if(splash)splash.remove();document.querySelector(".app").style.display="none";document.querySelector(".nav").style.display="none";if(regDone){if(window.TRLoginPinGate?.has())window.TRLoginPinGate.showEnter();else window.TRLoginPinGate?.showSet();}else{const rg=document.getElementById("registrationGate");if(rg)rg.style.display="flex";}}
else{
 try{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);await setPersistence(auth,browserLocalPersistence);db=getFirestore(app);
  window.TRAccountsGoogleRecovery=async()=>{const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});let user;if(isNativeApp()){await nativeGoogleSignIn();user=auth.currentUser;}else{const result=await signInWithPopup(auth,provider);user=result.user;}if(!user?.email)throw new Error("Google account email unavailable.");return {email:user.email,uid:user.uid};};window.TRAccountsReverifyGoogle=async()=>{const user=auth?.currentUser;if(!user)return false;const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});if(isNativeApp()){await nativeGoogleSignIn();return true;}const result=await reauthenticateWithPopup(user,provider);return !!result?.user;};
  onAuthStateChanged(auth,async user=>{currentUser=user||null;window.TRAuthUser=user||null;if(btn)btn.textContent=user?"Logout":"Login";authReadyResolve(user||null);lastCloudJSON=null;conflictPaused=false;status(user?"Gmail connected.":"Gmail Login");if(!user){showLoginGate(false);window.TRLoginPinGate?.hide();document.querySelector(".app").style.display="none";document.querySelector(".nav").style.display="none";const regDone=(()=>{try{return !!JSON.parse(localStorage.getItem("tr_accounts_registration_v1")||"{}").completed}catch{return false}})();if(regDone){if(window.TRLoginPinGate?.has())window.TRLoginPinGate.showEnter();else window.TRLoginPinGate?.showSet();}else{const rg=document.getElementById("registrationGate");if(rg)rg.style.display="flex";}fillProfile(await loadProfileLocal());const splash=document.getElementById("trSplash");if(splash)splash.remove();return;}showLoginGate(false);const regDone=(()=>{try{return !!JSON.parse(localStorage.getItem("tr_accounts_registration_v1")||"{}").completed}catch{return false}})();if(regDone){document.querySelector(".app").style.display="none";document.querySelector(".nav").style.display="none";if(window.TRLoginPinGate?.has())window.TRLoginPinGate.showEnter();else window.TRLoginPinGate?.showSet();}else{document.querySelector(".app").style.display="none";document.querySelector(".nav").style.display="none";const rg=document.getElementById("registrationGate");if(rg)rg.style.display="flex";}const splash=document.getElementById("trSplash");if(splash)splash.remove();try{const pRef=await cloudOwnerRef(user),pSnap=await getDoc(pRef),pData=pSnap.exists()?pSnap.data():{},localProfile=await loadProfileLocal();let cloudProfile={};if(user.uid===pRef.id&&pSnap.exists()){try{if(pData.profileEncrypted){cloudProfile=(pData.profileEncrypted.backupFormat==="TR-CLOUD-PROFILE-ENC-1"?(await window.TRAccountsCloudProfileDecrypt(pData.profileEncrypted)):(await window.TRAccountsCloudBackupDecrypt(pData.profileEncrypted)))?.profile||{};}else cloudProfile=pData.profile||{};if(pData.profile||(pData.profileEncrypted&&pData.profileEncrypted.backupFormat!=="TR-CLOUD-PROFILE-ENC-1")){const encryptedProfile=await window.TRAccountsCloudProfileEncrypt({kind:"profile",profile:cloudProfile});await setDoc(pRef,{profileEncrypted:encryptedProfile,profile:deleteField(),profileUpdatedAt:serverTimestamp()},{merge:true});}}catch(migrationError){console.warn("Legacy cloud profile migration failed",migrationError);}}fillProfile({email:user.email||"",name:cloudProfile.name||localProfile.name||user.displayName||"",phone:cloudProfile.phone||localProfile.phone||"",dob:cloudProfile.dob||localProfile.dob||"",gender:cloudProfile.gender||localProfile.gender||""});}catch(e){fillProfile({email:user.email||"",...await loadProfileLocal()});}await syncData();});
  const regGoogleBtn=document.getElementById("regGmailLogin"),regGoogleStatus=document.getElementById("regGmailStatus");if(regGoogleBtn)regGoogleBtn.addEventListener("click",async()=>{if(regGoogleStatus)regGoogleStatus.textContent="Opening Gmail / Google sign-in…";const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});try{if(isNativeApp()){await nativeGoogleSignIn();}else{await signInWithPopup(auth,provider);}if(regGoogleStatus)regGoogleStatus.textContent="Gmail login successful."; }catch(err){console.error(err);if(regGoogleStatus)regGoogleStatus.textContent="Login failed: "+(err.code||err.message);}});if(googleLoginBtn)googleLoginBtn.addEventListener("click",async()=>{loginMsg("Opening Gmail / Google sign-in…");const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});try{if(isNativeApp()){await nativeGoogleSignIn();}else{await signInWithPopup(auth,provider);}loginMsg("Login successful.");}catch(err){console.error(err);loginMsg("Google login failed: "+(err.code||err.message));}});
    if(btn)btn.addEventListener("click",async()=>{
   if(currentUser){try{await signOut(auth);status("Signed out.");}catch(e){console.error(e);status("Sign out failed.");}return;}
   const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:"select_account"});
   try{
    if(isNativeApp()){
      await nativeGoogleSignIn();
      currentUser=auth.currentUser||currentUser;
      if(!currentUser) throw new Error("Firebase Auth user session was not created after native Google sign-in.");
      status("Google account connected. Starting cloud sync…");
      await syncData();
    }else{
      const credential=await signInWithPopup(auth,provider);
      currentUser=credential.user||auth.currentUser;
      if(currentUser) await syncData();
    }
   }
   catch(err){console.error("Google sign-in failed:",err);status("Google Login failed ("+(err.code||err.message||"unknown")+"). Please try again.");}
  });
  document.getElementById("cloudSyncNow")?.addEventListener("click",async()=>{currentUser=auth?.currentUser||currentUser;if(!currentUser){status("Gmail login session not detected. Tap Gmail Login again.");return;}if(syncing){status("Sync already running.");return;}await syncData();});
  document.getElementById("deviceApprovalBtn")?.addEventListener("click",async()=>{
   const user=auth?.currentUser;if(!user){status("Sign in with Gmail before device approval.");return;}
   const ownerUid=prompt("Enter the cloud owner UID to request/check approval. Leave blank to review requests and revoke devices for your own Gmail. Type DISCONNECT to clear this device's owner-cloud link.");
   if(ownerUid===null)return;
   if(ownerUid.trim().toUpperCase()==="DISCONNECT"){await window.TRAccountsDisconnectApprovedOwner();alert("Owner-cloud link cleared. Your local data was not deleted. If server-side revocation failed, ask the owner to revoke this UID.");return;}
   if(ownerUid.trim()){
    try{const state=await window.TRAccountsCheckDeviceApproval(ownerUid);if(state==="not-requested"||state==="rejected"){await window.TRAccountsRequestDeviceApproval(ownerUid);alert("Approval request sent. Ask the owner to approve it.");return;}if(state==="pending"){alert("Approval is still pending. Ask the owner to review the request.");return;}if(state==="approved"){await syncData();alert("Owner approval verified. Ledger sync now uses the approved owner's cloud.");return;}}catch(e){alert("Approval check failed: "+e.message);}return;
   }
   try{const review=await window.TRAccountsReviewDeviceRequests();if(review.approvedDevices.length){const revokeUid=prompt("Approved device UIDs:\\n"+review.approvedDevices.join("\\n")+"\\n\\nEnter a UID to revoke access, or leave blank to finish.");if(revokeUid?.trim()){await window.TRAccountsRevokeApprovedDevice(revokeUid);alert("Device access revoked.");}}}catch(e){alert("Review failed: "+e.message);}
  });
  document.getElementById("deleteAccountData")?.addEventListener("click",async()=>{
   const confirmed=confirm("PERMANENTLY DELETE your TR Accounts cloud records, Firebase sign-in account, and local app data on this device? Downloaded/exported backups outside the app-managed folder are not deleted. This cannot be undone.");
   if(!confirmed)return;
   status("Re-authenticating and deleting account data…");
   const warnings=[];let result={cloudDeleted:false,authDeleted:false,warnings:[]};
   try{result=await window.TRAccountsDeleteAccount();warnings.push(...(result?.warnings||[]));}
   catch(err){warnings.push("Cloud deletion could not be completed: "+(err.code||err.message||"unknown error"));}
   if(!result?.cloudDeleted)warnings.push("Cloud records may remain in Firebase. Sign in again and retry deletion after resolving the reported issue.");
   if(result?.cloudDeleted&&!result?.authDeleted)warnings.push("Firebase Authentication account remains. Sign in again and retry account deletion.");
   let cleanup=null;
   try{cleanup=await window.TRStorage?.clearLocalData?.();warnings.push(...(cleanup?.warnings||[]));}
   catch(e){warnings.push("Local data/key cleanup failed: "+(e.message||e));}
   const preferences=window.Capacitor?.Plugins?.Preferences;
   try{await preferences?.clear?.();}catch(e){warnings.push("Native app preferences could not be cleared: "+(e.message||e));}
   if(cleanup?.backupFolderCleanup==="permission-denied"||cleanup?.backupFolderCleanup==="partial"||cleanup?.backupFolderCleanup==="failed")warnings.push("The app-managed backup folder may still contain files.");
   try{if(auth?.currentUser)await signOut(auth);}catch(e){warnings.push("Firebase sign-out failed after deletion: "+(e.message||e));}
   const complete=!!result?.cloudDeleted&&!!result?.authDeleted&&!warnings.length;
   status(complete?"TR Accounts cloud and local deletion completed. Reloading.":"Local cleanup attempted. Cloud/Auth deletion is incomplete or cleanup warnings remain; sign in again to retry.");
   if(warnings.length)alert("Deletion was attempted. Local data has been cleared where possible, but completion is not verified. Cloud/Auth status: "+(result?.cloudDeleted?"cloud records deleted":"cloud records may remain")+", "+(result?.authDeleted?"Firebase account deleted":"Firebase account may remain")+". Details: "+warnings.join(" • "));
   location.reload();
  });
  window.addEventListener("tr-accounts-data-updated",()=>{if(!currentUser)return;clearTimeout(timer);timer=setTimeout(async()=>{if(syncing)return;await guardedUpload();},1200);});
  window.addEventListener("tr-accounts-load-cloud",e=>{const d=e.detail||{};if(!Array.isArray(d.people)||!Array.isArray(d.transactions)){status("Cloud data format invalid");return;}const payload={...d,pinHash:"",recoveryHash:""};if(window.TRAccountsApplyCloudData){window.TRAccountsApplyCloudData(payload);status("Cloud data loaded");}else{localStorage.setItem("tr_accounts_data_v1",JSON.stringify(payload));alert("Cloud data saved locally. Reload app to apply.");}});
 }catch(err){console.error(err);status("Firebase initialization failed: "+(err.code||err.message));}
}
