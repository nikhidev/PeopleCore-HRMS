import {hashPassword} from "../api/auth.mjs";
import {one,pool,transaction} from "../api/db.mjs";

const password=process.env.DEMO_PASSWORD;
if(!password||password.length<12)throw new Error("Set a demo password.");
try{
 await transaction(async db=>{
  const marker=await one(db,"SELECT 1 FROM members WHERE email='employee@peoplecore.test'");if(marker)return;
  const departments={};
  for(const department of ["Product","People Operations","Finance"]){
   const item=await one(db,"INSERT INTO departments(name) VALUES($1) ON CONFLICT(name) DO UPDATE SET name=excluded.name RETURNING id",[department]);
   departments[department]=item.id;
  }
  const accounts={};
  for(const role of ["employee","manager","hr","payroll","admin"]){
   const item=await one(db,"INSERT INTO members(email,password_hash,role) VALUES($1,$2,$3) RETURNING id",[role+"@peoplecore.test",hashPassword(password),role]);
   accounts[role]=item.id;
  }
  const manager=await one(db,"INSERT INTO employees(account_id,name,job_title,department_id,hire_date,status) VALUES($1,'Maya Chen','Product manager',$2,current_date-600,'active') RETURNING id",[accounts.manager,departments.Product]);
  const employee=await one(db,"INSERT INTO employees(account_id,name,job_title,department_id,manager_id,hire_date,status) VALUES($1,'Jordan Rivera','Product designer',$2,$3,current_date-320,'active') RETURNING id",[accounts.employee,departments.Product,manager.id]);
  const newHire=await one(db,"INSERT INTO employees(name,job_title,department_id,manager_id,hire_date) VALUES('Samira Patel','Design researcher',$1,$2,current_date+3) RETURNING id",[departments.Product,manager.id]);
  for(const [record,base] of [[manager,720000],[employee,540000],[newHire,480000]]){
   await db.query("INSERT INTO shifts VALUES($1,'09:00','17:00','Asia/Kolkata')",[record.id]);
   await db.query("INSERT INTO salary VALUES($1,$2,35000,5000,2500)",[record.id,base]);
   await db.query("INSERT INTO leave_balances VALUES($1,extract(year FROM current_date)::int,20)",[record.id]);
  }
  await db.query("INSERT INTO attendance(employee_id,work_day,clock_in,clock_out) VALUES($1,current_date-1,(current_date-1)+time '09:00',(current_date-1)+time '18:30')",[employee.id]);
  await db.query("INSERT INTO reviews(employee_id,author_id,rating,summary) VALUES($1,$2,4,'Strong project handoffs and clear design documentation.')",[employee.id,accounts.manager]);
  await db.query("INSERT INTO documents(employee_id,filename,content) VALUES($1,'demo-welcome.txt',convert_to('Synthetic onboarding checklist for PeopleCore.','UTF8'))",[employee.id]);
 });
}finally{await pool.end();}
