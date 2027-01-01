import { createContext, useContext, useEffect, useState } from 'react'
import { isActiveRecord, todayISO } from './data.js'
import { allAreas, isManager, isReader, validateEntry, visibleEntries } from './opsModel.js'
import { Button, Field } from './ui.jsx'
import { postSampleStock } from './stockCycle.js'

const Context=createContext(null)
export const useOperations=()=>useContext(Context)
export function OperationsProvider({user,state,setState,isLive,accessFor,client,notify,onRecords,children}) {
  const [store,setStore]=useState({records:[],config:{},deliveries:[],audit:[]})
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [loading,setLoading]=useState(isLive)
  const outlets=state.outlets.filter(o=>isActiveRecord(o) && (allAreas(user)||user.distributors.map(String).includes(String(o.distributorId))))
  const ids=new Set(outlets.map(o=>String(o.id)))
  const entries=isLive?store.records:visibleEntries(state.operations||[],user,ids)
  async function call(input) {
    const headers={'Content-Type':'application/json'}
    if (isLive) {
      const {data}=await client.auth.getSession()
      if(!data.session) throw Error('Session expired. Sign in again.')
      headers.Authorization='Bearer '+data.session.access_token
    } else if(input.action!=='demoQuery') throw Error('AI requires a connected account and a configured model. No data was sent.')
    const res=await fetch('/sales2.0/operations',{method:'POST',headers,body:JSON.stringify(input)})
    if (!res.headers.get('content-type')?.includes('application/json')) throw Error('Operations service unavailable. Start the Sales 2.0 server.')
    const data=await res.json()
    if (!res.ok || data.error) throw Error(data.error||'Request failed.')
    return data
  }
  async function refresh() {
    if (!isLive) return
    setLoading(true)
    try { setStore(await call({action:'list'}));setError('') }
    catch(e) { setError(e.message) }
    finally {setLoading(false)}
  }
  useEffect(()=>{ refresh() },[user.id,isLive])
  useEffect(()=>{if(isLive)onRecords?.(store.records)},[isLive,store.records,onRecords])
  async function save(record,remove=false) {
    if (busy || loading || isReader(user)) return false
    setBusy(true)
    try {
      if (isLive) {
        setStore(await call(remove?{action:'remove',id:record.id}:{action:'save',record}))
      } else {
        const all=state.operations||[]
        if (remove && !isManager(user)) throw Error('Admin access required.')
        if (remove && all.some(r=>r.chainId===record.id)) throw Error('Remove the PO assignments first.')
        const old=all.find(r=>r.id===record.id)
        const next=remove?null:validateEntry(record,user,old,all,todayISO(),accessFor,ids)
        setState(prev=>{
          const updated=next ? postSampleStock(prev,next,todayISO()) : prev
          const saved=next && updated!==prev ? {...next,posted:true} : next
          return {...updated,operations:[...(saved?[saved]:[]),...(prev.operations||[]).filter(r=>r.id!==record.id)]}
        })
      }
      notify(remove?'Removed from operations.':'Saved to '+(isLive?'Sales 2.0 operations.':'the demo workspace.'),'success')
      return true
    } catch(e) {notify(e.message,'warning');return false}
    finally{setBusy(false)}
  }
  const query=(tables,query,language='sql',readOnly=true)=>call({action:isLive?'query':'demoQuery',tables,query,language,readOnly:readOnly||isReader(user)})
  return <Context.Provider value={{...store,entries,save,query,call,isLive,loading,error,busy,refresh,accessFor,user,notify}}>{children}</Context.Provider>
}

export async function readImage(file) {
  if(!file || !['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>4*1024*1024) throw Error('Choose a JPEG, PNG or WebP up to 4 MB.')
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.onerror=()=>reject(Error('Unable to read this image.'))
    reader.readAsDataURL(file)
  })
}
export function PhotoReview({mode,file,products,onResult}) {
  const ops=useOperations()
  const [provider,setProvider]=useState('gpt')
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>setStatus(''),[file])
  if(!ops || isReader(ops.user) || !file) return null
  async function review() {
    setBusy(true);setStatus('')
    try {
      const image=await readImage(file)
      const {answer}=await ops.call({action:'ai',mode,provider,image,data:products?.map(({id,name,pack})=>({id,name,pack}))})
      if (onResult) setStatus(onResult(JSON.parse(answer.replace(/^```(?:json)?\s*|\s*```$/g,''))))
      else setStatus(answer)
    } catch(e) {setStatus(e.message)}
    finally{setBusy(false)}
  }
  return <div className="photo-review">
    <Field label="Optional image analysis"><select value={provider} onChange={e=>setProvider(e.target.value)}><option value="gpt">GPT</option><option value="gemini">Gemini</option></select></Field>
    <Button icon="spark" disabled={busy || !ops.isLive || !ops.config[provider]} onClick={review}>{busy?'Reading…':'Send image to '+(provider==='gpt'?'GPT':'Gemini')}</Button>
    <small>{!ops.config[provider]?'Model not connected. Manual entry is available.':'Only send an authorized image. Check the result before saving.'}</small>
    {status && <p role="status">{status}</p>}
  </div>
}
