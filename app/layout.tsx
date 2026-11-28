import type { Metadata } from "next";
import "./styles.css";
export const metadata:Metadata={title:"PeopleCore HRMS",description:"Employee operations and payroll workspace"};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>;}
