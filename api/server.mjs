import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import {randomUUID} from "node:crypto";
import {z,ZodError} from "zod";
import {pool,one,rows,transaction} from "./db.mjs";
import {authRoutes,currentAccount,hashPassword} from "./auth.mjs";

const app=express(), root="/api/v1";
const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const uid=z.uuid(), date=z.iso.date(), name=z.string().trim().min(1).max(150), note=z.string().trim().min(1).max(4000);
const cents=z.number().int().min(0).max(100000000);
const staff=["hr","admin"];
const isStaff=u=>staff.includes(u.role);
const requireRole=(u,...roles)=>{if(!roles.includes(u.role))fail(403,"This action requires a different role.");};
const audit=(db,u,action,id,info={})=>db.query("INSERT INTO audit(actor_id,action,subject_id,detail) VALUES($1,$2,$3,$4)",[u.id,action,id,JSON.stringify(info)]);
const id=req=>uid.parse(req.params.id);
const notify=(db,employee,subject)=>db.query("INSERT INTO notifications(employee_id,subject) VALUES($1,$2)",[employee,subject]);
const employeeColumns="e.id,e.name,e.job_title,e.department_id,e.manager_id,e.hire_date,e.exit_date,e.status,e.account_id,d.name AS department";
async function employee(db,u,target,permission="record",lock=false){
 const row=await one(db,`SELECT ${employeeColumns} FROM employees e JOIN departments d ON d.id=e.department_id WHERE e.id=$1 ${lock?"FOR UPDATE OF e":""}`,[target]);
 if(!row)fail(404,"Employee unavailable.");
 const self=row.id===u.employee_id, manager=!!u.employee_id&&row.manager_id===u.employee_id&&u.role==="manager";
 if(permission==="pay" ? !self&&u.role!=="payroll" : permission==="manage" ? !manager&&!isStaff(u) : permission==="document" ? !self&&u.role!=="hr" : !self&&!manager&&!isStaff(u)&&u.role!=="payroll")
  fail(404,"Employee unavailable.");
 return row;
}
async function calculate(path,body){
 let response;
 try{response=await fetch((process.env.ANALYTICS_URL??"http://127.0.0.1:44082")+path,{method:"POST",headers:{"Content-Type":"application/json","X-Service-Key":process.env.SERVICE_KEY??""},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});}
 catch{fail(503,"Payroll processing service unavailable.");}
 if(!response.ok)fail(503,"Payroll processing service could not complete the request.");
 return response.json();
}
function get(path,fn){app.get(root+path,route(async(req,res)=>res.json(await fn(req,req.user))));}
function post(path,fn,code=200){app.post(root+path,route(async(req,res)=>res.status(code).json(await fn(req,req.user))));}
function put(path,fn){app.put(root+path,route(async(req,res)=>res.json(await fn(req,req.user))));}
app.disable("x-powered-by");
app.use(helmet(),cookieParser(),(req,res,next)=>{
 const now=Date.now();req.requestId=randomUUID();res.set("X-Request-Id",req.requestId).set("Cache-Control","no-store");
 res.on("finish",()=>console.log(JSON.stringify({id:req.requestId,method:req.method,path:req.path,status:res.statusCode,ms:Date.now()-now})));
 if(["POST","PUT"].includes(req.method)&&!req.is("application/json"))return next(Object.assign(new Error("Send JSON."),{status:415}));
 next();
},express.json({limit:"2mb"}));
app.get("/health",(_req,res)=>res.json({status:"ok"}));
app.get("/ready",route(async(_req,res)=>{await pool.query("SELECT 1 FROM departments LIMIT 1");res.json({status:"ready"});}));
const loginWindows=new Map();
app.use([root+"/auth/login",root+"/auth/register"],(req,res,next)=>{
 const now=Date.now();for(const [key,v] of loginWindows)if(v.until<=now)loginWindows.delete(key);
 const entry=loginWindows.get(req.ip)??{until:now+60000,count:0};entry.count++;loginWindows.set(req.ip,entry);
 if(entry.count>20)return res.status(429).json({error:"Try again in one minute."});next();
});
authRoutes(app,route,fail);
app.use(root,(req,_res,next)=>currentAccount(req).then(async account=>{
 if(!account)fail(401,"Sign in to continue.");
 const link=await one(pool,"SELECT id,status FROM employees WHERE account_id=$1",[account.id]);
 if(link?.status==="exited")fail(401,"Sign in to continue.");
 req.user={...account,employee_id:link?.id??null};next();
}).catch(next));
get("/me",(_req,u)=>u);
get("/departments",()=>rows(pool,"SELECT id,name FROM departments ORDER BY name"));
post("/departments",(req,u)=>transaction(async db=>{
 requireRole(u,...staff);const input=z.object({name}).parse(req.body);
 const item=await one(db,"INSERT INTO departments(name) VALUES($1) RETURNING *",[input.name]);await audit(db,u,"department.created",item.id);return item;
}),201);
get("/employees",(req,u)=>{
 const page=z.coerce.number().int().min(1).max(1000).parse(req.query.page??1);
 const search=z.string().max(100).parse(req.query.q??"");
 return rows(pool,`SELECT ${employeeColumns} FROM employees e JOIN departments d ON d.id=e.department_id
 WHERE ($2 IN ('hr','admin','payroll') OR e.id=$1 OR ($2='manager' AND e.manager_id=$1))
 AND position(lower($3) in lower(e.name))>0 ORDER BY e.name,e.id LIMIT 100 OFFSET $4`,[u.employee_id,u.role,search,(page-1)*100]);
});
get("/employees/:id",(req,u)=>employee(pool,u,id(req)));
post("/employees",(req,u)=>transaction(async db=>{
 requireRole(u,...staff);
 const input=z.object({name,jobTitle:name,departmentId:uid,managerId:uid.optional(),hireDate:date,
  email:z.email().max(254).toLowerCase(),password:z.string().min(12).max(128)}).parse(req.body);
 if(!await one(db,"SELECT id FROM departments WHERE id=$1",[input.departmentId]))fail(404,"Department unavailable.");
 if(input.managerId&&!await one(db,"SELECT e.id FROM employees e JOIN members m ON m.id=e.account_id WHERE e.id=$1 AND m.role='manager' AND e.status='active'",[input.managerId]))fail(404,"Manager unavailable.");
 const account=await one(db,"INSERT INTO members(email,password_hash,role) VALUES($1,$2,'employee') RETURNING id",[input.email,hashPassword(input.password)]);
 const record=await one(db,"INSERT INTO employees(account_id,name,job_title,department_id,manager_id,hire_date) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[account.id,input.name,input.jobTitle,input.departmentId,input.managerId,input.hireDate]);
 await db.query("INSERT INTO shifts VALUES($1,'09:00','17:00','Asia/Kolkata')",[record.id]);
 await audit(db,u,"employee.onboarded",record.id);return record;
}),201);
post("/employees/:id/status",(req,u)=>transaction(async db=>{
 requireRole(u,...staff);const emp=await employee(db,u,id(req),"record",true);
 const input=z.object({status:z.enum(["active","exited"]),exitDate:date.optional()}).parse(req.body);
 if(emp.status==="exited")fail(409,"Employee has already exited.");
 if(input.status==="active"&&emp.status!=="onboarding")fail(409,"Employee is already active.");
 if(input.status==="exited"&&(!input.exitDate||input.exitDate<new Date(emp.hire_date).toISOString().slice(0,10)))fail(400,"Choose a valid exit date.");
 await db.query("UPDATE employees SET status=$1,exit_date=$2 WHERE id=$3",[input.status,input.status==="exited"?input.exitDate:null,emp.id]);
 if(input.status==="exited"&&emp.account_id){await db.query("DELETE FROM sessions WHERE account_id=$1",[emp.account_id]);}
 await audit(db,u,"employee."+input.status,emp.id);return {status:input.status};
}));
get("/employees/:id/shift",async(req,u)=>{const e=await employee(pool,u,id(req));return await one(pool,"SELECT start_local,end_local,zone FROM shifts WHERE employee_id=$1",[e.id])??null;});
put("/employees/:id/shift",(req,u)=>transaction(async db=>{
 requireRole(u,...staff);const emp=await employee(db,u,id(req),"record",true);
 const input=z.object({start:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),end:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),zone:z.string().max(70)}).parse(req.body);
 if(input.start===input.end)fail(400,"Shift start and end must differ.");
 if(!await one(db,"SELECT name FROM pg_timezone_names WHERE name=$1",[input.zone]))fail(400,"Enter a valid IANA time zone.");
 await db.query("INSERT INTO shifts VALUES($1,$2,$3,$4) ON CONFLICT(employee_id) DO UPDATE SET start_local=$2,end_local=$3,zone=$4",[emp.id,input.start,input.end,input.zone]);
 await audit(db,u,"shift.updated",emp.id);return input;
}));
get("/holidays",()=>rows(pool,"SELECT day,label FROM holidays ORDER BY day DESC LIMIT 100"));
post("/holidays",(req,u)=>transaction(async db=>{
 requireRole(u,...staff);const v=z.object({day:date,label:name}).parse(req.body);
 await db.query("INSERT INTO holidays VALUES($1,$2) ON CONFLICT(day) DO UPDATE SET label=$2",[v.day,v.label]);await audit(db,u,"holiday.updated",null,v);return v;
}));
get("/employees/:id/attendance",async(req,u)=>{
 const e=await employee(pool,u,id(req));return rows(pool,"SELECT id,work_day::text,clock_in,clock_out FROM attendance WHERE employee_id=$1 ORDER BY work_day DESC LIMIT 90",[e.id]);
});
async function workDay(db,e,instant){
 const row=await one(db,`SELECT (($2::timestamptz AT TIME ZONE zone)::date -
 CASE WHEN end_local<start_local AND ($2::timestamptz AT TIME ZONE zone)::time<end_local THEN 1 ELSE 0 END)::text AS day
 FROM shifts WHERE employee_id=$1`,[e.id,instant]);
 if(!row)fail(409,"A shift is required.");return row.day;
}
post("/attendance/clock",(req,u)=>transaction(async db=>{
 if(!u.employee_id)fail(403,"An employee account is required.");
 const action=z.enum(["in","out"]).parse(req.body.action);
 const emp=await employee(db,u,u.employee_id,"record",true);
 if(emp.status!=="active")fail(409,"Activate the employee before recording attendance.");
 const now=new Date().toISOString();
 let item;
 if(action==="in"){
  const day=await workDay(db,emp,now);
  item=await one(db,"INSERT INTO attendance(employee_id,work_day,clock_in) VALUES($1,$2,$3) RETURNING id",[emp.id,day,now]);
 }else{
  item=await one(db,"UPDATE attendance SET clock_out=$1 WHERE employee_id=$2 AND clock_out IS NULL AND clock_in<$1 AND clock_in>=$1::timestamptz-interval '24 hours' RETURNING id",[now,emp.id]);
  if(!item)fail(409,"No valid open attendance session.");
 }
 await audit(db,u,"attendance."+action,item.id);return item;
}));
put("/employees/:id/attendance",(req,u)=>transaction(async db=>{
 const emp=await employee(db,u,id(req),"manage",true);
 const v=z.object({clockIn:z.iso.datetime(),clockOut:z.iso.datetime(),reason:note}).parse(req.body);
 const elapsed=Date.parse(v.clockOut)-Date.parse(v.clockIn);
 if(elapsed<=0||elapsed>86400000)fail(400,"Attendance must span more than zero and at most 24 hours.");
 const day=await workDay(db,emp,v.clockIn);
 const item=await one(db,"INSERT INTO attendance(employee_id,work_day,clock_in,clock_out) VALUES($1,$2,$3,$4) ON CONFLICT(employee_id,work_day) DO UPDATE SET clock_in=$3,clock_out=$4 RETURNING id",[emp.id,day,v.clockIn,v.clockOut]);
 await audit(db,u,"attendance.corrected",item.id,{reason:v.reason,day});return item;
}));
get("/leaves",(_req,u)=>rows(pool,`SELECT l.id,l.employee_id,e.name,l.starts::text,l.ends::text,l.kind,l.reason,l.days,l.status FROM leaves l JOIN employees e ON e.id=l.employee_id WHERE
 l.employee_id=$1 OR $2 IN ('hr','admin') OR ($2='manager' AND e.manager_id=$1) ORDER BY l.created_at DESC LIMIT 100`,[u.employee_id,u.role]));
async function leaveDays(db,starts,ends){
 return (await one(db,`SELECT count(*)::int AS count FROM generate_series($1::date,$2::date,'1 day') AS g(day)
 WHERE extract(isodow FROM g.day)<6 AND NOT EXISTS(SELECT 1 FROM holidays h WHERE h.day=g.day::date)`,[starts,ends])).count;
}
post("/leaves",(req,u)=>transaction(async db=>{
 if(!u.employee_id)fail(403,"An employee account is required.");
 const emp=await employee(db,u,u.employee_id,"record",true);
 if(emp.status!=="active")fail(409,"Employee must be active.");
 const v=z.object({starts:date,ends:date,kind:z.enum(["paid","unpaid"]),reason:note}).parse(req.body);
 if(v.starts>v.ends||v.starts.slice(0,4)!==v.ends.slice(0,4)||Date.parse(v.ends)-Date.parse(v.starts)>90*86400000)fail(400,"Choose a range of at most 91 days in one calendar year.");
 if(await one(db,"SELECT id FROM leaves WHERE employee_id=$1 AND status<>'rejected' AND starts<=$3 AND ends>=$2",[emp.id,v.starts,v.ends]))fail(409,"Leave overlaps an existing request.");
 const days=await leaveDays(db,v.starts,v.ends);
 if(!days)fail(400,"Leave has no working days.");
 await db.query("INSERT INTO leave_balances VALUES($1,$2,20) ON CONFLICT DO NOTHING",[emp.id,Number(v.starts.slice(0,4))]);
 const item=await one(db,"INSERT INTO leaves(employee_id,starts,ends,kind,reason,days) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,days,status",[emp.id,v.starts,v.ends,v.kind,v.reason,days]);
 await audit(db,u,"leave.requested",item.id);return item;
}),201);
post("/leaves/:id/decision",(req,u)=>transaction(async db=>{
 const v=z.object({decision:z.enum(["approved","rejected"])}).parse(req.body);
 const initial=await one(db,"SELECT employee_id FROM leaves WHERE id=$1",[id(req)]);
 if(!initial)fail(404,"Leave unavailable.");
 const emp=await employee(db,u,initial.employee_id,"manage",true);
 if(emp.id===u.employee_id)fail(403,"You cannot decide your own leave.");
 const item=await one(db,"SELECT *,starts::text AS from_day FROM leaves WHERE id=$1 FOR UPDATE",[id(req)]);
 if(item.status===v.decision)return {status:item.status};
 if(item.status!=="pending")fail(409,"Leave decision is final.");
 if(v.decision==="approved"&&item.kind==="paid"){
  const year=Number(item.from_day.slice(0,4));
  const sum=await one(db,`SELECT b.allowance,COALESCE((SELECT sum(days)::int FROM leaves WHERE employee_id=$1 AND status='approved'
    AND kind='paid' AND extract(year FROM starts)=$2),0) AS used FROM leave_balances b WHERE employee_id=$1 AND year=$2`,[emp.id,year]);
  if(!sum||sum.used+item.days>sum.allowance)fail(409,"Insufficient paid leave balance.");
 }
 await db.query("UPDATE leaves SET status=$1 WHERE id=$2",[v.decision,item.id]);await notify(db,emp.id,"Leave "+v.decision);await audit(db,u,"leave."+v.decision,item.id);return {status:v.decision};
}));
get("/employees/:id/balances",async(req,u)=>{
 const e=await employee(pool,u,id(req));
 return rows(pool,`SELECT year,allowance,COALESCE((SELECT sum(days)::int FROM leaves WHERE employee_id=b.employee_id
 AND status='approved' AND kind='paid' AND extract(year FROM starts)=b.year),0) AS used FROM leave_balances b WHERE employee_id=$1 ORDER BY year DESC`,[e.id]);
});
get("/employees/:id/salary",async(req,u)=>{const e=await employee(pool,u,id(req),"pay");return await one(pool,"SELECT * FROM salary WHERE employee_id=$1",[e.id])??null;});
put("/employees/:id/salary",(req,u)=>transaction(async db=>{
 requireRole(u,"payroll");const emp=await employee(db,u,id(req),"pay",true);
 const v=z.object({base:cents,allowance:cents,deduction:cents,overtimeRate:cents}).parse(req.body);
 await db.query("INSERT INTO salary VALUES($1,$2,$3,$4,$5) ON CONFLICT(employee_id) DO UPDATE SET base_cents=$2,allowance_cents=$3,deduction_cents=$4,overtime_rate_cents=$5",[emp.id,v.base,v.allowance,v.deduction,v.overtimeRate]);
 await audit(db,u,"salary.updated",emp.id);return {saved:true};
}));
get("/payroll/rules",(_req,u)=>{requireRole(u,"payroll");return rows(pool,"SELECT version,deduction_bps,standard_minutes FROM payroll_rules ORDER BY version DESC");});
post("/payroll/rules",(req,u)=>transaction(async db=>{
 requireRole(u,"payroll");const v=z.object({deductionBps:z.number().int().min(0).max(10000),standardMinutes:z.number().int().min(60).max(1440)}).parse(req.body);
 await db.query("SELECT pg_advisory_xact_lock(440812)");
 const item=await one(db,"INSERT INTO payroll_rules(version,deduction_bps,standard_minutes) SELECT COALESCE(max(version),0)+1,$1,$2 FROM payroll_rules RETURNING version",[v.deductionBps,v.standardMinutes]);
 await audit(db,u,"payroll.rule_created",null,item);return item;
}),201);
get("/payroll/runs",(_req,u)=>{requireRole(u,"payroll");return rows(pool,"SELECT id,period::text,rule_version,created_at FROM payroll_runs ORDER BY period DESC LIMIT 36");});
post("/payroll/runs",(req,u)=>transaction(async db=>{
 requireRole(u,"payroll");const {period}=z.object({period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/)}).parse(req.body);
 await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",["peoplecore-payroll:"+period]);
 const existing=await one(db,"SELECT id,period::text,rule_version FROM payroll_runs WHERE period=$1",[period]);
 if(existing)return {...existing,replayed:true};
 const input=await one(db,`WITH bounds AS (SELECT $1::date AS first,($1::date+interval '1 month - 1 day')::date AS last),
 days AS (SELECT g.day::date AS day FROM bounds b,generate_series(b.first,b.last,'1 day') g(day)
  WHERE extract(isodow from g.day)<6 AND NOT EXISTS(SELECT 1 FROM holidays h WHERE h.day=g.day::date)),
 rule AS (SELECT version,deduction_bps,standard_minutes FROM payroll_rules ORDER BY version DESC LIMIT 1)
 SELECT rule.*, (SELECT count(*)::int FROM days) AS period_days,
 COALESCE((SELECT json_agg(people ORDER BY people.employee_id) FROM (
 SELECT e.id AS employee_id,s.base_cents,s.allowance_cents,s.deduction_cents,s.overtime_rate_cents,
 (SELECT count(*)::int FROM days WHERE day>=e.hire_date AND (e.exit_date IS NULL OR day<=e.exit_date)) AS employed_days,
 (SELECT count(*)::int FROM days d WHERE d.day>=e.hire_date AND (e.exit_date IS NULL OR d.day<=e.exit_date)
 AND EXISTS(SELECT 1 FROM leaves l WHERE l.employee_id=e.id AND l.kind='unpaid' AND l.status='approved' AND d.day BETWEEN l.starts AND l.ends)) AS unpaid_days,
 (SELECT COALESCE(sum(GREATEST(0,floor(extract(epoch FROM (a.clock_out-a.clock_in))/60)::int-rule.standard_minutes)),0)::int
 FROM attendance a WHERE a.employee_id=e.id AND a.work_day BETWEEN b.first AND b.last AND a.clock_out IS NOT NULL
 AND a.work_day>=e.hire_date AND (e.exit_date IS NULL OR a.work_day<=e.exit_date)) AS overtime_minutes
 FROM employees e JOIN salary s ON s.employee_id=e.id CROSS JOIN bounds b
 WHERE e.status IN ('active','exited') AND e.hire_date<=b.last AND (e.exit_date IS NULL OR e.exit_date>=b.first)
 ) people),'[]'::json) AS employees FROM rule`,[period]);
 if(!input.period_days||!input.employees.length)fail(409,"No configured employees in this pay period.");
 if(input.employees.length>500)fail(409,"This review build supports 500 employees per payroll run.");
 const {results}=await calculate("/payroll",{period_days:input.period_days,deduction_bps:input.deduction_bps,employees:input.employees});
 const run=await one(db,"INSERT INTO payroll_runs(period,rule_version,created_by) VALUES($1,$2,$3) RETURNING id,period::text,rule_version",[period,input.version,u.id]);
 for(const [i,person] of input.employees.entries()){
  await db.query("INSERT INTO payslips(run_id,employee_id,input,totals) VALUES($1,$2,$3,$4)",[run.id,person.employee_id,JSON.stringify({...person,period_days:input.period_days,deduction_bps:input.deduction_bps,standard_minutes:input.standard_minutes}),JSON.stringify(results[i])]);
 }
 await audit(db,u,"payroll.run_created",run.id,{period,employees:input.employees.length,version:input.version});return {...run,replayed:false};
}));
get("/payslips",(_req,u)=>rows(pool,`SELECT p.id,p.employee_id,e.name,r.period::text,r.rule_version,p.totals FROM payslips p JOIN payroll_runs r ON r.id=p.run_id JOIN employees e ON e.id=p.employee_id
 WHERE ($2='payroll' OR p.employee_id=$1) ORDER BY r.period DESC,e.name LIMIT 100`,[u.employee_id,u.role]));
get("/payslips/:id",async(req,u)=>{
 const item=await one(pool,`SELECT p.id,e.name,p.employee_id,r.period::text,r.rule_version,p.input,p.totals FROM payslips p JOIN employees e ON e.id=p.employee_id JOIN payroll_runs r ON r.id=p.run_id
 WHERE p.id=$1 AND ($3='payroll' OR p.employee_id=$2)`,[id(req),u.employee_id,u.role]);if(!item)fail(404,"Payslip unavailable.");return item;
});
post("/payroll/runs/:id/verify",async(req,u)=>{
 requireRole(u,"payroll");
 const run=await one(pool,"SELECT id FROM payroll_runs WHERE id=$1",[id(req)]);
 if(!run)fail(404,"Run unavailable.");
 const slips=await rows(pool,"SELECT input,totals FROM payslips WHERE run_id=$1 ORDER BY employee_id",[run.id]);
 if(!slips.length)fail(409,"Run has no payslip snapshots.");
 const {period_days,deduction_bps}=slips[0].input;
 const employees=slips.map(({input:{period_days:_days,deduction_bps:_bps,standard_minutes:_standard,...employee}})=>employee);
 const {results}=await calculate("/payroll",{period_days,deduction_bps,employees});
 const matches=results.length===slips.length&&results.every((result,i)=>{
  const stored=slips[i].totals;
  return Object.keys(result).length===Object.keys(stored).length&&Object.entries(result).every(([key,value])=>stored[key]===value);
 });
 await audit(pool,u,"payroll.snapshot_verified",run.id,{matches});
 return {id:run.id,count:slips.length,matches};
});
app.get(root+"/payroll/runs/:id/export",route(async(req,res)=>{
 requireRole(req.user,"payroll");const run=await one(pool,"SELECT id,period::text FROM payroll_runs WHERE id=$1",[id(req)]);
 if(!run)fail(404,"Run unavailable.");
 const items=await rows(pool,"SELECT employee_id,totals FROM payslips WHERE run_id=$1 ORDER BY employee_id",[run.id]);
 await audit(pool,req.user,"payroll.mock_export",run.id);
 res.attachment("peoplecore-mock-"+run.period+".csv").type("text/csv").send(["mode,employee_reference,net_cents",...items.map(p=>"MOCK,"+p.employee_id+","+p.totals.net_cents)].join("\n")+"\n");
}));
get("/employees/:id/reviews",async(req,u)=>{
 const emp=await employee(pool,u,id(req));
 if(u.role==="payroll"&&emp.id!==u.employee_id)fail(404,"Review unavailable.");
 return rows(pool,"SELECT id,rating,summary,created_at FROM reviews WHERE employee_id=$1 ORDER BY created_at DESC LIMIT 50",[emp.id]);
});
post("/employees/:id/reviews",(req,u)=>transaction(async db=>{
 const emp=await employee(db,u,id(req),"manage",true);
 if(emp.id===u.employee_id)fail(403,"You cannot review yourself.");
 const v=z.object({rating:z.number().int().min(1).max(5),summary:note}).parse(req.body);
 const item=await one(db,"INSERT INTO reviews(employee_id,author_id,rating,summary) VALUES($1,$2,$3,$4) RETURNING id",[emp.id,u.id,v.rating,v.summary]);
 await audit(db,u,"review.created",item.id);return item;
}),201);
get("/employees/:id/documents",async(req,u)=>{const e=await employee(pool,u,id(req),"document");return rows(pool,"SELECT id,filename,created_at FROM documents WHERE employee_id=$1 ORDER BY created_at DESC LIMIT 50",[e.id]);});
post("/employees/:id/documents",(req,u)=>transaction(async db=>{
 const emp=await employee(db,u,id(req),"document",true);
 const v=z.object({filename:z.string().regex(/^[\w .-]{1,120}$/),contents:z.base64().max(1398104)}).parse(req.body);
 const data=Buffer.from(v.contents,"base64");if(!data.length||data.length>1048576)fail(400,"Maximum document size is 1 MiB.");
 const item=await one(db,"INSERT INTO documents(employee_id,filename,content) VALUES($1,$2,$3) RETURNING id",[emp.id,v.filename,data]);await audit(db,u,"document.uploaded",item.id);return item;
}),201);
app.get(root+"/documents/:id/download",route(async(req,res)=>{
 const item=await one(pool,"SELECT id,employee_id,filename,content FROM documents WHERE id=$1",[id(req)]);if(!item)fail(404,"Document unavailable.");
 await employee(pool,req.user,item.employee_id,"document");await audit(pool,req.user,"document.downloaded",item.id);
 res.attachment(item.filename).type("application/octet-stream").send(item.content);
}));
app.get(root+"/leaves/:id/calendar",route(async(req,res)=>{
 const item=await one(pool,"SELECT id,employee_id,starts::text,(ends+1)::text AS exclusive_end FROM leaves WHERE id=$1 AND status='approved'",[id(req)]);
 if(!item)fail(404,"Approved leave unavailable.");await employee(pool,req.user,item.employee_id,"record");
 const clean=s=>s.replaceAll("-","");
 const stamp=new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,"");
 res.attachment("approved-leave.ics").type("text/calendar").send(["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//PeopleCore//Approved leave//EN","BEGIN:VEVENT","UID:"+item.id+"@peoplecore.test","DTSTAMP:"+stamp,"DTSTART;VALUE=DATE:"+clean(item.starts),"DTEND;VALUE=DATE:"+clean(item.exclusive_end),"SUMMARY:Approved leave","END:VEVENT","END:VCALENDAR",""].join("\r\n"));
}));
get("/notifications",(_req,u)=>rows(pool,"SELECT id,subject,delivered_at FROM notifications WHERE employee_id=$1 AND delivered_at IS NOT NULL ORDER BY delivered_at DESC LIMIT 50",[u.employee_id]));
get("/notifications/jobs",(_req,u)=>{requireRole(u,...staff);return rows(pool,"SELECT id,subject,attempts,deliver_at,error FROM notifications WHERE delivered_at IS NULL ORDER BY deliver_at LIMIT 100");});
post("/notifications/jobs/:id/retry",(req,u)=>transaction(async db=>{
 requireRole(u,...staff);
 const item=await one(db,"UPDATE notifications SET attempts=0,error=NULL,deliver_at=now() WHERE id=$1 AND delivered_at IS NULL AND attempts>=5 RETURNING id",[id(req)]);
 if(!item)fail(404,"Failed notification unavailable.");
 await audit(db,u,"notification.retry",item.id);return item;
}));
get("/analytics",async(_req,u)=>{
 requireRole(u,...staff);
 const data=await rows(pool,`SELECT to_char(m,'YYYY-MM') AS month,
 (SELECT count(*)::int FROM employees WHERE hire_date<m+interval '1 month' AND (exit_date IS NULL OR exit_date>=m+interval '1 month')) AS headcount,
 (SELECT count(*)::int FROM employees WHERE hire_date>=m AND hire_date<m+interval '1 month') AS hires,
 (SELECT count(*)::int FROM employees WHERE exit_date>=m AND exit_date<m+interval '1 month') AS exits,
 (SELECT count(*)::int FROM attendance WHERE work_day>=m AND work_day<m+interval '1 month' AND clock_out IS NOT NULL) AS attendance,
 (SELECT count(*)::int FROM leaves l CROSS JOIN LATERAL generate_series(GREATEST(l.starts,m::date),LEAST(l.ends,(m+interval '1 month - 1 day')::date),'1 day') g(day)
 WHERE l.status='approved' AND l.kind='paid' AND extract(isodow FROM g.day)<6 AND NOT EXISTS(SELECT 1 FROM holidays h WHERE h.day=g.day::date)) AS leave_days
 FROM generate_series(date_trunc('month',current_date)-interval '5 months',date_trunc('month',current_date),'1 month') m ORDER BY m`);
 const balance=await one(pool,"SELECT COALESCE(sum(allowance),0)::int AS allowance FROM leave_balances WHERE year=extract(year FROM current_date)");
 const usage=await one(pool,"SELECT COALESCE(sum(days),0)::int AS used FROM leaves WHERE status='approved' AND kind='paid' AND extract(year FROM starts)=extract(year FROM current_date)");
 return calculate("/analytics",{months:data,annual_allowance:balance.allowance,annual_used:usage.used});
});
get("/audit",(_req,u)=>{requireRole(u,...staff);return rows(pool,"SELECT action,subject_id,created_at FROM audit ORDER BY id DESC LIMIT 100");});
app.use((_req,res)=>res.status(404).json({error:"Endpoint unavailable."}));
app.use((error,req,res,_next)=>{
 if(error instanceof ZodError)return res.status(400).json({error:"Invalid input.",fields:error.issues.map(x=>x.path.join(".")),requestId:req.requestId});
 const status=error.status??(error.code==="23505"?409:error.code==="23514"?400:500);
 if(status>=500)console.error(JSON.stringify({requestId:req.requestId,code:error.code??error.name}));
 res.status(status).json({error:error.status&&status<500?error.message:status===409?"This record conflicts with an existing record.":status===400?"Invalid record.":"Service could not finish the request.",requestId:req.requestId});
});
export {app};
if(process.env.NODE_ENV!=="test"){
 const server=app.listen(Number(process.env.API_PORT??44081),process.env.API_HOST??"127.0.0.1");
 for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>server.close(()=>pool.end()));
}
