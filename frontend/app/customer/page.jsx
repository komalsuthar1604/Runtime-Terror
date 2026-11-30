import CustomerDashboard from "../../components/CustomerDashboard";
import { requireCustomerArea } from "../../lib/roles";
import { DEMO_OWNER } from "../../lib/storage";

export const metadata = { title: "My applications" };

export default async function CustomerPage() {
  const viewer = await requireCustomerArea();
  return <CustomerDashboard ownerKey={viewer.userId || DEMO_OWNER} name={viewer.name} />;
}
