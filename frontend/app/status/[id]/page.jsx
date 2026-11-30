import ApplicationStatus from "../../../components/ApplicationStatus";
import { requireCustomer } from "../../../lib/customer-auth";

export const metadata = { title: "Application status" };

export default async function StatusPage({ params }) {
  await requireCustomer();
  const { id } = await params;
  return <ApplicationStatus key={id} id={id} />;
}

