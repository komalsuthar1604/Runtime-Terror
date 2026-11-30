import Forbidden from "../../../../components/Forbidden";
import StaffCase from "../../../../components/StaffCase";
import { checkStaffAccess } from "../../../../lib/roles";

export const metadata = { title: "Review case" };

export default async function CasePage({ params }) {
  const access = await checkStaffAccess();
  if (!access.allowed) return <Forbidden />;
  const { id } = await params;
  return <StaffCase key={id} id={id} />;
}
