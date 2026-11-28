import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test,after} from "node:test";
import request from "supertest";
import {pool} from "../api/db.mjs";
process.env.NODE_ENV="test";
const {app}=await import("../api/server.mjs");
const {hashPassword}=await import("../api/auth.mjs");
const root="/api/v1", password="synthetic-qa-password";
const accounts=[], employees=[];
let department,run;
async function actor(role){
 const email=randomUUID()+"@qa.example";
 const {rows:[item]}=await pool.query("INSERT INTO members(email,password_hash,role) VALUES($1,$2,$3) RETURNING id",[email,hashPassword(password),role]);
 accounts.push(item.id);return {id:item.id,email,client:request.agent(app)};
}
async function login(a){await a.client.post(root+"/auth/login").send({email:a.email,password}).expect(200);}
async function person(actor,manager){
 const {rows:[item]}=await pool.query("INSERT INTO employees(account_id,name,job_title,department_id,manager_id,hire_date,status) VALUES($1,'Synthetic QA','Test role',$2,$3,'2024-02-01','active') RETURNING id",[actor.id,department,manager]);
 employees.push(item.id);
 await pool.query("INSERT INTO shifts VALUES($1,'22:00','06:00','Asia/Kolkata')",[item.id]);return item.id;
}
after(async()=>{
 try{
  if(run){await pool.query("DELETE FROM payslips WHERE run_id=$1",[run]);await pool.query("DELETE FROM payroll_runs WHERE id=$1",[run]);}
  for(const table of ["notifications","documents","reviews","leave_balances","leaves","attendance","salary","shifts"])
    await pool.query("DELETE FROM "+table+" WHERE employee_id=ANY($1::uuid[])",[employees]);
  await pool.query("DELETE FROM audit WHERE actor_id=ANY($1::uuid[])",[accounts]);
  for(const id of employees.reverse())await pool.query("DELETE FROM employees WHERE id=$1",[id]);
  await pool.query("DELETE FROM sessions WHERE account_id=ANY($1::uuid[])",[accounts]);
  await pool.query("DELETE FROM members WHERE id=ANY($1::uuid[])",[accounts]);
  if(department)await pool.query("DELETE FROM departments WHERE id=$1",[department]);
 }finally{await pool.end();}
});
test("overnight attendance, leap-year leave, salary isolation and immutable payroll replay",async()=>{
 const h=await actor("hr"),p=await actor("payroll"),m=await actor("manager"),e=await actor("employee"), outsider=await actor("employee");
 for(const a of [h,p,m,e,outsider])await login(a);
 department=(await h.client.post(root+"/departments").send({name:"QA "+randomUUID()}).expect(201)).body.id;
 const manager=await person(m),employee=await person(e,manager),unrelated=await person(outsider);
 const path=root+"/employees/"+employee;
 await outsider.client.get(path).expect(404);
 await e.client.put(path+"/salary").send({base:1,allowance:0,deduction:0,overtimeRate:0}).expect(403);
 await p.client.put(path+"/salary").send({base:210000,allowance:21000,deduction:2100,overtimeRate:6000}).expect(200);
 await m.client.get(path+"/salary").expect(404);
 await h.client.get(path+"/salary").expect(404);
 await e.client.get(path+"/salary").expect(200);
 await m.client.put(path+"/attendance").send({clockIn:"2024-02-28T18:30:00Z",clockOut:"2024-02-29T03:30:00Z",reason:"Approved synthetic overnight correction"}).expect(200);
 assert.equal((await e.client.get(path+"/attendance").expect(200)).body[0].work_day,"2024-02-28");
 const leave={starts:"2024-02-29",ends:"2024-02-29",kind:"unpaid",reason:"Synthetic leave"};
 const created=(await e.client.post(root+"/leaves").send(leave).expect(201)).body;
 await e.client.post(root+"/leaves").send(leave).expect(409);
 await outsider.client.post(root+"/leaves/"+created.id+"/decision").send({decision:"approved"}).expect(404);
 await m.client.post(root+"/leaves/"+created.id+"/decision").send({decision:"approved"}).expect(200);
 const calendar=await e.client.get(root+"/leaves/"+created.id+"/calendar").expect(200);
 assert.match(calendar.text,/DTEND;VALUE=DATE:20240301/);
 const file=(await e.client.post(path+"/documents").send({filename:"QA.txt",contents:"VGVzdA=="}).expect(201)).body.id;
 await e.client.get(root+"/documents/"+file+"/download").expect(200);
 await m.client.get(root+"/documents/"+file+"/download").expect(404);
 await h.client.get(root+"/documents/"+file+"/download").expect(200);
 const payload={period:"2024-02-01"};
 await m.client.post(root+"/payroll/runs").send(payload).expect(403);
 const service=process.env.ANALYTICS_URL;
 try{
  process.env.ANALYTICS_URL="http://127.0.0.1:1";
  await p.client.post(root+"/payroll/runs").send(payload).expect(503);
 }finally{
  if(service===undefined)delete process.env.ANALYTICS_URL;
  else process.env.ANALYTICS_URL=service;
 }
 assert.equal((await pool.query("SELECT id FROM payroll_runs WHERE period=$1",[payload.period])).rowCount,0);
 const pair=await Promise.all([1,2].map(()=>p.client.post(root+"/payroll/runs").send(payload).expect(200)));
 run=pair[0].body.id;
 assert.equal(pair[1].body.id,run);assert.deepEqual(pair.map(r=>r.body.replayed).sort(),[false,true]);
 const slips=(await e.client.get(root+"/payslips").expect(200)).body;
 assert.equal(slips.length,1);
 assert.equal(slips[0].totals.net_cents,212700);
 const snapshot=(await e.client.get(root+"/payslips/"+slips[0].id).expect(200)).body;
 assert.equal(snapshot.input.period_days,21);
 assert.equal(snapshot.input.overtime_minutes,60);
 await p.client.put(path+"/salary").send({base:300000,allowance:0,deduction:0,overtimeRate:0}).expect(200);
 assert.equal((await p.client.post(root+"/payroll/runs").send(payload).expect(200)).body.id,run);
 assert.deepEqual((await e.client.get(root+"/payslips/"+slips[0].id).expect(200)).body,snapshot);
 const verification=await p.client.post(root+"/payroll/runs/"+run+"/verify").send({}).expect(200);
 assert.equal(verification.body.matches,true);
 await outsider.client.get(root+"/payslips/"+slips[0].id).expect(404);
 const exportFile=await p.client.get(root+"/payroll/runs/"+run+"/export").expect(200);
 assert.match(exportFile.text,/MOCK,.*212700/);
 const {rows:[failed]}=await pool.query("INSERT INTO notifications(employee_id,subject,attempts,error) VALUES($1,'Synthetic failure',5,'Synthetic error') RETURNING id",[employee]);
 await e.client.post(root+"/notifications/jobs/"+failed.id+"/retry").send({}).expect(403);
 const jobs=await h.client.get(root+"/notifications/jobs").expect(200);
 assert.ok(jobs.body.some(job=>job.id===failed.id&&job.attempts===5));
 await h.client.post(root+"/notifications/jobs/"+failed.id+"/retry").send({}).expect(200);
 await h.client.get(root+"/analytics").expect(200);
 await h.client.post(root+"/employees/"+unrelated+"/status").send({status:"exited",exitDate:"2024-02-29"}).expect(200);
 await outsider.client.get(root+"/me").expect(401);
 await outsider.client.post(root+"/auth/login").send({email:outsider.email,password}).expect(401);
});
