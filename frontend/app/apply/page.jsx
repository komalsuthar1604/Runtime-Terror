import ApplyForm from "../../components/ApplyForm";
import { requireCustomerArea } from "../../lib/roles";
import { DEMO_OWNER } from "../../lib/storage";

export const metadata = { title: "Savings application" };

export default async function ApplyPage() {
  const viewer = await requireCustomerArea();
  return <ApplyForm ownerKey={viewer.userId || DEMO_OWNER} />;
}
