import ApplicationStatus from "../../../components/ApplicationStatus";
import { requireCustomerArea } from "../../../lib/roles";

export const metadata = { title: "Application status" };

export default async function StatusPage({ params }) {
  await requireCustomerArea();
  const { id } = await params;
  return <ApplicationStatus key={id} id={id} />;
}
