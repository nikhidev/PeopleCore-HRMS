import {test,expect} from "@playwright/test";
async function login(page,role){
 await page.goto("/");
 await page.getByLabel("Email address").fill(role+"@peoplecore.test");
 await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Workforce overview"})).toBeVisible();
}
test("HR opens workforce trends and an employee profile",async({page})=>{
 await login(page,"hr");
 await expect(page.getByRole("region",{name:"Workforce trends"})).toBeVisible();
 if(process.env.HR_CAPTURE==="true")await page.screenshot({path:"output/evidence/dashboard.png"});
 await page.getByRole("button",{name:"People",exact:true}).click();
 await page.getByRole("button",{name:"Jordan Rivera",exact:true}).click();
 await expect(page.getByRole("region",{name:"Private documents"})).toContainText("demo-welcome.txt");
});
test("employee sees time clock and leave but no payroll controls on mobile",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await login(page,"employee");
 await expect(page.getByRole("button",{name:"Payroll",exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Attendance",exact:true}).click();
 await expect(page.getByRole("region",{name:"Attendance history"})).toBeVisible();
 await page.getByRole("button",{name:"Leave",exact:true}).click();
 await expect(page.getByRole("region",{name:"Request leave"})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test("payroll specialist can open payroll preparation",async({page})=>{
 await login(page,"payroll");
 await page.getByRole("button",{name:"Payroll",exact:true}).click();
 await expect(page.getByRole("region",{name:"Prepare payroll"})).toBeVisible();
 await expect(page.getByRole("region",{name:"Salary components"})).toBeVisible();
});
