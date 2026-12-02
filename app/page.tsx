"use client";
import {useState,type FormEvent,type ReactNode} from "react";
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from "@tanstack/react-query";

type User={id:string;email:string;role:string;employee_id:string|null};
type Employee={id:string;name:string;job_title:string;department:string;department_id:string;manager_id:string|null;hire_date:string;status:string};
type Department={id:string;name:string};
type Attendance={id:string;work_day:string;clock_in:string;clock_out?:string};
type Shift={start_local:string;end_local:string;zone:string};
type Leave={id:string;employee_id:string;name:string;starts:string;ends:string;kind:string;status:string;days:number;reason:string};
type Balance={year:number;allowance:number;used:number};
type Slip={id:string;name:string;period:string;rule_version:number;totals:Record<string,number>};
type Run={id:string;period:string;rule_version:number};
type Analytics={months:{month:string;headcount:number;hires:number;exits:number;attendance:number;leave_days:number;attrition_rate:number|null}[];leave_utilization:number};
type Document={id:string;filename:string};
type Review={id:string;rating:number;summary:string;created_at:string};
type Mutation=(path:string,data:object,message?:string,method?:string)=>Promise<boolean>;
const api="/api/v1";
const cash=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const money=(value:number)=>cash.format(value/100);
const value=(data:FormData,key:string)=>String(data.get(key)??"");
const day=()=>new Date().toISOString().slice(0,10);
const clock=(value?:string)=>value?new Date(value).toLocaleString():"Open";
let refresh:Promise<Response>|null=null;
async function request<T>(path:string,data?:object,method="POST",retry=true):Promise<T>{
 const response=await fetch(api+path,data===undefined?{}:{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 if(response.status===401&&retry&&!path.startsWith("/auth/")){
  refresh??=fetch(api+"/auth/refresh",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).finally(()=>{refresh=null;});
  if((await refresh).ok)return request<T>(path,data,method,false);
 }
 if(response.status===204)return undefined as T;
 const result=await response.json();if(!response.ok)throw new Error(result.error??"Request failed.");return result;
}
function useData<T>(path:string,enabled=true){return useQuery({queryKey:[path],queryFn:()=>request<T>(path),enabled,retry:false});}
function Field({name,label,type="text",initial,optional=false}:{name:string;label:string;type?:string;initial?:string;optional?:boolean}){
 return <label>{label}<input name={name} type={type} required={!optional} defaultValue={initial} step={type==="number"?"any":undefined}/></label>;
}
function Pick({name,label,options,optional=false}:{name:string;label:string;options:[string,string][];optional?:boolean}){
 return <label>{label}<select name={name} required={!optional} defaultValue=""><option value="">{optional?"None":"Choose…"}</option>{options.map(([item,label])=><option key={item} value={item}>{label}</option>)}</select></label>;
}
function Panel({title,children}:{title:string;children:ReactNode}){return <section className="panel" aria-label={title}><h2>{title}</h2>{children}</section>;}
function Metric({label,value}:{label:string;value:string|number}){return <div className="metric"><p>{label}</p><strong>{value}</strong></div>;}
function submit(action:Mutation,path:string,build:(data:FormData)=>object,message?:string,method?:string){
 return (event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const form=event.currentTarget;void action(path,build(new FormData(form)),message,method).then(ok=>{if(ok&&method!=="PUT")form.reset();});};
}
function Portal(){
 const query=useQueryClient();
 const [tab,setTab]=useState("Overview"),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const [creating,setCreating]=useState(false);
 const registration=useData<{registrationEnabled:boolean}>("/auth/config");
 const session=useData<User>("/me"),user=session.data;
 const staff=!!user&&["hr","admin"].includes(user.role);
 const payroll=user?.role==="payroll";
 const employees=useData<Employee[]>("/employees",!!user);
 const analytics=useData<Analytics>("/analytics",staff);
 const notifications=useData<{id:string;subject:string;delivered_at:string}[]>("/notifications",!!user?.employee_id);
 const action:Mutation=async(path,data,message="Saved.",method="POST")=>{
  setBusy(true);setStatus("");
  try {
   const result=await request<{replayed?:boolean;matches?:boolean}>(path,data,method);
   if(path==="/auth/logout"){setTab("Overview");query.clear();query.setQueryData(["/me"],null);}
   else await query.invalidateQueries();
   setStatus(result?.matches===false?"The recalculated payroll did not match its snapshot.":result?.replayed?"This period already has a saved payroll run.":message);return true;
  }catch(error){setStatus((error as Error).message);return false;}finally{setBusy(false);}
 };
 if(session.isPending)return <main><p>Loading workspace…</p></main>;
 if(!user)return <main className="login"><div className="brand"><span className="mark">P</span>PeopleCore</div><Panel title={creating?"Create a self-service account":"Sign in"}><p className="muted">Open your employee operations workspace.</p>{status&&<p className="status" role="status">{status}</p>}<form className="form-footer" key={String(creating)} onSubmit={submit(action,creating?"/auth/register":"/auth/login",f=>({email:value(f,"email"),password:value(f,"password"),...(creating?{name:value(f,"name")}:{})}),"")}>{creating&&<Field name="name" label="Name"/>}<Field name="email" label="Email address" type="email"/><Field name="password" label="Password" type="password"/>{creating&&<p>Use fictional employee details and a password with at least 12 characters.</p>}<button className="primary" disabled={busy}>{creating?"Create account":"Sign in"}</button>{registration.data?.registrationEnabled&&<button type="button" disabled={busy} onClick={()=>{setCreating(!creating);setStatus("");}}>{creating?"Back to sign in":"Create an account"}</button>}</form></Panel></main>;
 const modules:[string,string][]=[["Overview","▥"],["People","◎"],["Leave","◫"],...(user.employee_id?[["Attendance","◷"] as [string,string],["Payslips","≡"] as [string,string]]:[]),...(payroll?[["Payroll","▤"] as [string,string]]:[]),...(staff?[["Departments","▦"] as [string,string],["Audit","◇"] as [string,string]]:[])];
 const me=employees.data?.find(e=>e.id===user.employee_id);
 return <div className="shell"><aside><div className="brand"><span className="mark">P</span>PeopleCore</div><nav aria-label="Workspace">{modules.map(([name,icon])=><button key={name} aria-current={tab===name?"page":undefined} onClick={()=>{setTab(name);setStatus("");}}><span aria-hidden="true">{icon}</span>{name}</button>)}</nav><div className="profile"><strong>{me?.name??"People Operations"}</strong><p>{user.email}</p></div></aside>
 <div><header><strong>People Operations</strong><div className="row"><span className="badge">{user.role}</span><button className="secondary" disabled={busy} onClick={()=>void action("/auth/logout",{},"Signed out.")}>Sign out</button></div></header><main>
 <div className="hero"><h1>{tab==="Overview"?"Workforce overview":tab}</h1><p className="muted">{tab==="Overview"?"Employee records, time off, and payroll in one workspace.":""}</p></div>
 {status&&<p className="status" role="status">{status}</p>}
 {tab==="Overview"&&<div className="stack"><div className="metrics"><Metric label="Visible people" value={employees.data?.length??0}/>{analytics.data&&<><Metric label="Latest headcount" value={analytics.data.months.at(-1)?.headcount??0}/><Metric label="Paid leave utilization" value={Math.round(analytics.data.leave_utilization*100)+"%"}/></>}{me&&<Metric label="Employment status" value={me.status}/>}</div>
 {analytics.isError&&<p role="alert">{analytics.error.message}</p>}{analytics.data&&<Panel title="Workforce trends"><div className="table"><table><thead><tr>{["Month","Headcount","Hires","Exits","Completed shifts","Paid leave days","Attrition"].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{analytics.data.months.map(m=><tr key={m.month}><td>{m.month}</td><td>{m.headcount}</td><td>{m.hires}</td><td>{m.exits}</td><td>{m.attendance}</td><td>{m.leave_days}</td><td>{m.attrition_rate===null?"—":Math.round(m.attrition_rate*100)+"%"}</td></tr>)}</tbody></table></div></Panel>}
 {me&&<Panel title="Notifications">{notifications.data?.length?notifications.data.map(n=><p className="timeline" key={n.id}>{n.subject} · {clock(n.delivered_at)}</p>):<p>No delivered notifications.</p>}</Panel>}</div>}
 {tab==="People"&&<People records={employees.data??[]} user={user} staff={staff} action={action} busy={busy}/>}
 {tab==="Leave"&&<LeaveDesk user={user} staff={staff} action={action} busy={busy}/>}
 {tab==="Attendance"&&user.employee_id&&<TimeDesk id={user.employee_id} action={action} busy={busy}/>}
 {tab==="Payslips"&&<Payslips/>}
 {tab==="Payroll"&&payroll&&<Payroll records={employees.data??[]} action={action} busy={busy}/>}
 {tab==="Departments"&&staff&&<Departments action={action} busy={busy}/>}
 {tab==="Audit"&&staff&&<Audit action={action} busy={busy}/>}
 </main></div></div>;
}
function Departments({action,busy}:{action:Mutation;busy:boolean}){
 const list=useData<Department[]>("/departments"),holidays=useData<{day:string;label:string}[]>("/holidays");
 return <div className="grid"><Panel title="Organization structure">{(list.data??[]).map(d=><p className="timeline" key={d.id}>{d.name}</p>)}<form className="form-footer" onSubmit={submit(action,"/departments",f=>({name:value(f,"name")}))}><Field name="name" label="Department name"/><button className="primary" disabled={busy}>Add department</button></form></Panel>
 <Panel title="Holiday calendar">{(holidays.data??[]).map(h=><p className="timeline" key={h.day}>{h.day.slice(0,10)} · {h.label}</p>)}<form className="form-footer" onSubmit={submit(action,"/holidays",f=>({day:value(f,"day"),label:value(f,"label")}))}><Field name="day" label="Holiday date" type="date"/><Field name="label" label="Holiday label"/><button className="primary" disabled={busy}>Save holiday</button></form></Panel></div>;
}
function People({records,user,staff,action,busy}:{records:Employee[];user:User;staff:boolean;action:Mutation;busy:boolean}){
 const [selected,setSelected]=useState(""),[search,setSearch]=useState("");
 const departments=useData<Department[]>("/departments",staff);
 const item=records.find(e=>e.id===selected);
 return <div className="stack">
 <Panel title="Employee directory"><label>Find an employee<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by name"/></label><div className="table"><table><thead><tr><th>Name</th><th>Department</th><th>Title</th><th>Status</th></tr></thead><tbody>{records.filter(e=>e.name.toLowerCase().includes(search.toLowerCase())).map(e=><tr key={e.id}><td><button className="link" onClick={()=>setSelected(e.id)}>{e.name}</button></td><td>{e.department}</td><td>{e.job_title}</td><td><span className="badge">{e.status}</span></td></tr>)}</tbody></table></div></Panel>
 {item&&<EmployeeDetail key={item.id} employee={item} records={records} user={user} staff={staff} action={action} busy={busy}/>}
 {staff&&<Panel title="Onboard employee"><form onSubmit={submit(action,"/employees",f=>({name:value(f,"name"),jobTitle:value(f,"title"),departmentId:value(f,"department"),managerId:value(f,"manager")||undefined,hireDate:value(f,"hire"),email:value(f,"email"),password:value(f,"password")}),"Employee added to onboarding.")}><div className="grid"><Field name="name" label="Employee name"/><Field name="title" label="Job title"/><Pick name="department" label="Department" options={(departments.data??[]).map(d=>[d.id,d.name])}/><Pick name="manager" label="Manager (optional)" options={records.filter(r=>r.status==="active").map(r=>[r.id,r.name])} optional/><Field name="hire" label="Hire date" type="date" initial={day()}/><Field name="email" label="Account email" type="email"/><Field name="password" label="Temporary demo password" type="password"/></div><button className="primary" disabled={busy}>Create employee</button></form></Panel>}</div>;
}
function EmployeeDetail({employee,records,user,staff,action,busy}:{employee:Employee;records:Employee[];user:User;staff:boolean;action:Mutation;busy:boolean}){
 const path="/employees/"+employee.id;
 const self=user.employee_id===employee.id;
 const canManage=staff||(user.role==="manager"&&user.employee_id===employee.manager_id);
 const canDocument=self||user.role==="hr";
 const canReview=user.role!=="payroll"||self;
 const reviews=useData<Review[]>(path+"/reviews",canReview),docs=useData<Document[]>(path+"/documents",canDocument),shift=useData<Shift>(path+"/shift");
 const [uploadError,setUploadError]=useState("");
 return <div className="stack"><Panel title={employee.name}><p>{employee.department} · {employee.job_title} · Hired {employee.hire_date.slice(0,10)}</p><p className="muted">Reports to {records.find(r=>r.id===employee.manager_id)?.name??"—"}</p>
 {staff&&employee.status==="onboarding"&&<button className="primary" disabled={busy} onClick={()=>void action(path+"/status",{status:"active"},"Employee activated.")}>Activate employee</button>}
 {staff&&employee.status!=="exited"&&<details><summary>Offboard employee</summary><form onSubmit={submit(action,path+"/status",f=>({status:"exited",exitDate:value(f,"date")}),"Employee offboarded.")}><Field name="date" label="Exit date" type="date" initial={day()}/><button className="secondary" disabled={busy}>Confirm offboarding</button></form></details>}</Panel>
 <div className="grid"><Panel title="Assigned shift">{shift.data&&<p>{shift.data.start_local.slice(0,5)} to {shift.data.end_local.slice(0,5)} · {shift.data.zone}</p>}{staff&&<form className="form-footer" onSubmit={submit(action,path+"/shift",f=>({start:value(f,"start"),end:value(f,"end"),zone:value(f,"zone")}),"Shift saved.","PUT")}><div className="grid"><Field name="start" label="Shift start" type="time"/><Field name="end" label="Shift end" type="time"/><Field name="zone" label="IANA time zone" initial={shift.data?.zone??"Asia/Kolkata"}/></div><button className="small" disabled={busy}>Save shift</button></form>}</Panel>
 {canManage&&<Panel title="Attendance correction"><form onSubmit={submit(action,path+"/attendance",f=>({clockIn:new Date(value(f,"in")).toISOString(),clockOut:new Date(value(f,"out")).toISOString(),reason:value(f,"reason")}),"Correction recorded.","PUT")}><Field name="in" label="Clock-in time" type="datetime-local"/><Field name="out" label="Clock-out time" type="datetime-local"/><Field name="reason" label="Reason"/><button className="small" disabled={busy}>Save correction</button></form></Panel>}</div>
 {canReview&&<Panel title="Performance reviews">{reviews.data?.length?reviews.data.map(r=><p className="timeline" key={r.id}><strong>{r.rating}/5</strong> · {r.summary}</p>):<p>No reviews recorded.</p>}{canManage&&!self&&<form className="form-footer" onSubmit={submit(action,path+"/reviews",f=>({rating:Number(value(f,"rating")),summary:value(f,"summary")}))}><Field name="rating" label="Rating from 1 to 5" type="number"/><label>Review summary<textarea name="summary" required/></label><button className="small" disabled={busy}>Add review</button></form>}</Panel>}
 {canDocument&&<Panel title="Private documents">{(docs.data??[]).map(d=><p className="timeline" key={d.id}><a className="link" href={api+"/documents/"+d.id+"/download"}>{d.filename}</a></p>)}{uploadError&&<p role="alert">{uploadError}</p>}<form className="form-footer" onSubmit={async event=>{
 event.preventDefault();const form=event.currentTarget;const file=new FormData(form).get("file");
 if(!(file instanceof File)||file.size<1||file.size>1048576){setUploadError("Select a file from 1 byte to 1 MiB.");return;}
 setUploadError("");const bytes=new Uint8Array(await file.arrayBuffer());
 if(await action(path+"/documents",{filename:file.name,contents:btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(""))},"Document uploaded."))form.reset();
 }}><Field name="file" label="Upload document" type="file"/><button className="small" disabled={busy}>Save document</button></form></Panel>}</div>;
}
function LeaveDesk({user,staff,action,busy}:{user:User;staff:boolean;action:Mutation;busy:boolean}){
 const list=useData<Leave[]>("/leaves"),balance=useData<Balance[]>("/employees/"+user.employee_id+"/balances",!!user.employee_id);
 const decision=staff||user.role==="manager";
 return <div className="stack">{user.employee_id&&<div className="grid"><Panel title="Request leave"><form onSubmit={submit(action,"/leaves",f=>({starts:value(f,"from"),ends:value(f,"to"),kind:value(f,"kind"),reason:value(f,"reason")}),"Leave requested.")}><div className="grid"><Field name="from" label="Start date" type="date"/><Field name="to" label="End date" type="date"/><Pick name="kind" label="Leave type" options={[["paid","Paid"],["unpaid","Unpaid"]]}/></div><Field name="reason" label="Reason"/><button className="primary" disabled={busy}>Submit request</button></form></Panel>
 <Panel title="Paid leave balance">{(balance.data??[]).map(b=><p className="timeline" key={b.year}>{b.year} · {b.allowance-b.used} of {b.allowance} days available</p>)}{!balance.data?.length&&<p>Balance appears after the first request.</p>}</Panel></div>}
 <Panel title="Leave requests">{list.isError&&<p role="alert">{list.error.message}</p>}{!list.data?.length&&<p>No leave requests.</p>}{(list.data??[]).map(l=><div className="timeline row spread" key={l.id}><div><strong>{l.name}</strong><p>{l.starts} to {l.ends} · {l.days} days · {l.kind}</p><p className="muted">{l.reason}</p></div><div className="row"><span className="badge">{l.status}</span>{l.status==="approved"&&<a className="link" href={api+"/leaves/"+l.id+"/calendar"}>Calendar</a>}{decision&&l.employee_id!==user.employee_id&&l.status==="pending"&&<><button className="small" disabled={busy} onClick={()=>void action("/leaves/"+l.id+"/decision",{decision:"approved"})}>Approve</button><button className="secondary" disabled={busy} onClick={()=>void action("/leaves/"+l.id+"/decision",{decision:"rejected"})}>Reject</button></>}</div></div>)}</Panel></div>;
}
function TimeDesk({id,action,busy}:{id:string;action:Mutation;busy:boolean}){
 const data=useData<Attendance[]>("/employees/"+id+"/attendance"),shift=useData<Shift>("/employees/"+id+"/shift");
 const open=data.data?.find(x=>!x.clock_out);
 return <div className="stack"><Panel title="Shift and time clock"><p>{shift.data?shift.data.start_local.slice(0,5)+" to "+shift.data.end_local.slice(0,5)+" · "+shift.data.zone:"Loading shift…"}</p><button className="primary form-footer" disabled={busy||data.isPending} onClick={()=>void action("/attendance/clock",{action:open?"out":"in"},open?"Clocked out.":"Clocked in.")}>{open?"Clock out":"Clock in"}</button></Panel>
 <Panel title="Attendance history"><div className="table"><table><thead><tr><th>Shift date</th><th>Clock in</th><th>Clock out</th></tr></thead><tbody>{(data.data??[]).map(a=><tr key={a.id}><td>{a.work_day}</td><td>{clock(a.clock_in)}</td><td>{clock(a.clock_out)}</td></tr>)}</tbody></table></div></Panel></div>;
}
function Payslips(){
 const list=useData<Slip[]>("/payslips"),[selected,setSelected]=useState("");
 const detail=useData<Slip>("/payslips/"+selected,!!selected);
 return <div className="stack"><Panel title="Available payslips">{!list.data?.length&&<p>No payroll has been issued for this account.</p>}{(list.data??[]).map(p=><div className="row spread timeline" key={p.id}><div>{p.name} · {p.period.slice(0,7)} · {money(p.totals.net_cents)} net</div><button className="small" onClick={()=>setSelected(p.id)}>View payslip</button></div>)}</Panel>
 {detail.data&&<Panel title={"Payslip for "+detail.data.name}><p>{detail.data.period.slice(0,7)} · Rule version {detail.data.rule_version}</p><div className="metrics">{[["gross_cents","Gross pay"],["deduction_cents","Deductions"],["overtime_cents","Overtime"],["net_cents","Net pay"]].map(([k,v])=><Metric key={k} label={v} value={money(detail.data!.totals[k])}/>)}</div></Panel>}</div>;
}
function Payroll({records,action,busy}:{records:Employee[];action:Mutation;busy:boolean}){
 const runs=useData<Run[]>("/payroll/runs"),rules=useData<{version:number;deduction_bps:number;standard_minutes:number}[]>("/payroll/rules");
 return <div className="stack"><div className="grid"><Panel title="Prepare payroll"><form onSubmit={submit(action,"/payroll/runs",f=>({period:value(f,"period")+"-01"}),"Payroll run saved.")}><Field name="period" label="Pay month" type="month" initial={day().slice(0,7)}/><button className="primary" disabled={busy}>Run payroll</button></form></Panel>
 <Panel title="Version payroll rules">{rules.data?.[0]&&<p>Version {rules.data[0].version} · {rules.data[0].deduction_bps/100}% deduction · {rules.data[0].standard_minutes} standard minutes</p>}
 <form className="form-footer" onSubmit={submit(action,"/payroll/rules",f=>({deductionBps:Math.round(Number(value(f,"percent"))*100),standardMinutes:Number(value(f,"minutes"))}))}><Field name="percent" label="Percentage deduction" type="number"/><Field name="minutes" label="Standard shift minutes" type="number"/><button className="small" disabled={busy}>Save new rule version</button></form></Panel></div>
 <Panel title="Salary components"><form onSubmit={event=>{
 event.preventDefault();const form=event.currentTarget,data=new FormData(form);
 const cents=(key:string)=>Math.round(Number(value(data,key))*100);
 void action("/employees/"+value(data,"person")+"/salary",{base:cents("base"),allowance:cents("allowance"),deduction:cents("deduction"),overtimeRate:cents("overtime")},"Salary saved.","PUT");
 }}><Pick name="person" label="Employee" options={records.map(r=>[r.id,r.name])}/><div className="grid"><Field name="base" label="Monthly base in USD" type="number"/><Field name="allowance" label="Allowance in USD" type="number"/><Field name="deduction" label="Fixed deduction in USD" type="number"/><Field name="overtime" label="Overtime per hour in USD" type="number"/></div><button className="small" disabled={busy}>Save salary components</button></form></Panel>
 <Panel title="Payroll history">{!runs.data?.length&&<p>No payroll runs yet.</p>}{(runs.data??[]).map(r=><div className="timeline row spread" key={r.id}><strong>{r.period.slice(0,7)} · Rule version {r.rule_version}</strong><div className="row"><button className="small" disabled={busy} onClick={()=>void action("/payroll/runs/"+r.id+"/verify",{},"Saved payroll snapshot recalculated.")}>Verify snapshot</button><a className="link" href={api+"/payroll/runs/"+r.id+"/export"}>Download mock export</a></div></div>)}</Panel><Payslips/></div>;
}
function Audit({action,busy}:{action:Mutation;busy:boolean}){
 const entries=useData<{action:string;subject_id:string|null;created_at:string}[]>("/audit");
 const jobs=useData<{id:string;subject:string;attempts:number;error?:string}[]>("/notifications/jobs");
 return <div className="grid"><Panel title="Audit activity">{(entries.data??[]).map((a,i)=><p className="timeline" key={i}>{a.action} · {clock(a.created_at)}</p>)}{!entries.data?.length&&<p>No audit events.</p>}</Panel>
 <Panel title="Notification jobs">{(jobs.data??[]).map(j=><div className="timeline row spread" key={j.id}><p>{j.subject} · {j.error??"Queued"}</p>{j.attempts>=5&&<button className="small" disabled={busy} onClick={()=>void action("/notifications/jobs/"+j.id+"/retry",{})}>Retry</button>}</div>)}{!jobs.data?.length&&<p>No waiting notifications.</p>}</Panel></div>;
}
export default function Page(){const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{staleTime:3000}}}));return <QueryClientProvider client={client}><Portal/></QueryClientProvider>;}
