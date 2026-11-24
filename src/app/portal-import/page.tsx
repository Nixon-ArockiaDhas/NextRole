import { currentAccount } from "../../services/accounts";
import { PortalImport } from "../../components/portal-import";
export default async function PortalImportPage() {
  const account = await currentAccount();
  return <main style={{ maxWidth: 960, margin: "40px auto", padding: 24 }}><PortalImport signedIn={Boolean(account)} /></main>;
}
