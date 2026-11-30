import Forbidden from "../../components/Forbidden";
import StaffQueue from "../../components/StaffQueue";
import { checkStaffAccess } from "../../lib/roles";

export const metadata = { title: "Staff review queue" };

export default async function StaffPage() {
  const access = await checkStaffAccess();
  if (!access.allowed) return <Forbidden />;
  return <StaffQueue authMode={access.mode} />;
}
