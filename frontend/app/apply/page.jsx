import ApplyForm from "../../components/ApplyForm";
import { requireCustomer } from "../../lib/customer-auth";

export const metadata = { title: "Savings application" };

export default async function ApplyPage() {
  await requireCustomer();
  return <ApplyForm />;
}

