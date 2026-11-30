import StaffCase from "../../../../components/StaffCase";

export const metadata = { title: "Review case" };

export default async function CasePage({ params }) {
  const { id } = await params;
  return <StaffCase key={id} id={id} />;
}

