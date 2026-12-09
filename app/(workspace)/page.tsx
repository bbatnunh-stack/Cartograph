import { Suspense } from "react";
import { getCurrentOrganization } from "@/lib/organization";

async function OrganizationName() {
  const organization = await getCurrentOrganization();
  return <h1 className="font-semibold">{organization.name}</h1>;
}

export default function WorkspacePage() {
  return (
    <div className="p-3">
      <Suspense>
        <OrganizationName />
      </Suspense>
    </div>
  );
}
