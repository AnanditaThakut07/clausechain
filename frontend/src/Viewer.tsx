import { useEffect, useState } from "react";
import { api, type Contract, type ContractDetail } from "./api";

export function Viewer({ contract, onDelete }: { contract: Contract; onDelete: () => void }) {
  const [detail, setDetail] = useState<ContractDetail>();
  const [error, setError] = useState("");
  useEffect(() => {
    api.read(contract.id).then(setDetail, (reason: Error) => setError(reason.message));
  }, [contract.id]);

  return (
    <article className="viewer">
      <header>
        <div>
          <h2>{contract.counterparty}</h2>
          <p className="muted">{contract.filename}</p>
        </div>
        <button onClick={onDelete}>Delete</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="sheets" tabIndex={0} role="region" aria-label={`${contract.counterparty} contract text`}>
        {detail?.pages.map((page) =>
          contract.kind === "pdf" ? (
            <figure className="sheet" key={page.number}>
              {/* The page is a picture, so screen readers get the extracted text below. */}
              <img src={api.pageUrl(contract.id, page.number)} alt="" loading="lazy" width="1400" height="1980" />
              <figcaption className="sr-only">Page {page.number}. {page.text}</figcaption>
            </figure>
          ) : (
            <div className="sheet text" key={page.number}>{page.text}</div>
          ),
        )}
      </div>
    </article>
  );
}
