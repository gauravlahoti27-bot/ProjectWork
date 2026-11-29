import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "../components/States";

export default function NotFound() {
  return (
    <div className="not-found">
      <EmptyState icon={Compass} title="This page doesn't exist" actions={<Link className="btn btn-primary" to="/">Go to the home page</Link>}>
        The link may be out of date, or the address was typed wrong.
      </EmptyState>
    </div>
  );
}
