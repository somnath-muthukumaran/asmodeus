import { useState } from "react";
import {
  type ChangeFold,
  type ChangeLine,
  ChangeLines,
  CodeBlock,
  CommentBeside,
  ComparedText,
  DocumentEditor,
  DocumentParts,
  DocumentText,
  SuggestedText,
  Written,
} from "../src/index.ts";
import styles from "./gallery.module.css";
import local from "./read.module.css";
import { Section } from "./section.tsx";

const longWord = "Sauerkrautfermentationsgefässdeckelhalterung".repeat(3);
const recipe = `const jar = { cabbage: 800, salt: 16 };
// ${"Press the leaves down until the brine covers them. ".repeat(4)}
function wait(days) {
  return days > 10 ? "sour" : "crisp";
}
`;
const note = `---
kind: recipe
---
# Pickled beets

Boil until **soft**, then _slice_ them. See [the jar guide](https://example.com/jars).

- [x] Jars scalded
- [ ] Labels written

| Step | Minutes |
| --- | --- |
| Boil | 40 |

\`\`\`
salt = 2 * water
\`\`\`
`;
const big = Array.from({ length: 500 }, (_, at) => `step(${at + 1});`).join(
  "\n",
);

const oldBread = [
  { id: "1", text: "## Bread" },
  { id: "2", text: "Bake it in a hot oven for **thirty** minutes." },
  { id: "3", text: "- Add seeds" },
];
const newBread = [
  { id: "1", text: "## Bread" },
  { id: "2", text: "Bake it in a hot oven for **forty** minutes." },
  { id: "4", text: `Let it rest. ${longWord}` },
];

const same = (at: number, text: string): ChangeLine => ({
  kind: "same",
  before: at,
  after: at,
  text,
});

const soup: (ChangeLine | ChangeFold)[] = [
  { kind: "fold", lines: [same(1, "pot = large"), same(2, "fire = low")] },
  same(3, "add(onions)"),
  { kind: "removed", before: 4, text: "add(salt, 30)" },
  { kind: "added", after: 4, text: "add(salt, 12)" },
  {
    kind: "added",
    after: 5,
    text: `add(herbs) // ${"parsley, thyme, ".repeat(12)}`,
  },
  same(5, "simmer(40)"),
  { kind: "fold", lines: [same(6, "taste()")] },
];

const many: ChangeLine[] = Array.from({ length: 500 }, (_, at) => ({
  kind: at % 3 === 0 ? "added" : "same",
  after: at + 1,
  ...(at % 3 !== 0 && { before: at + 1 }),
  text: `knead(${at + 1})`,
}));

export function Read() {
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState<ChangeLine>();
  const [answers, setAnswers] = useState([
    { who: "Basil Green", text: "Sea salt, the coarse one." },
  ]);
  const [resolved, setResolved] = useState(false);
  return (
    <div className={styles.sections}>
      <Section title="Text with marks">
        <DocumentText>
          <Written text={note} />
        </DocumentText>
        <p>
          <Written inline text="Use **coarse** salt, not `table` salt." />
        </p>
      </Section>
      <Section title="Document">
        <DocumentText>
          <h1>Sourdough at home</h1>
          <h2>Feeding the starter</h2>
          <p>
            Stir in equal parts of <code>flour</code> and <code>water</code>,
            then leave it somewhere warm. See <a href="#oven">the oven notes</a>
            .
          </p>
          <h3>What you need</h3>
          <ul>
            <li>A glass jar</li>
            <li>A wooden spoon</li>
          </ul>
          <ol>
            <li>Weigh the flour.</li>
            <li>Add the water.</li>
          </ol>
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Smell</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1</td>
                <td>Flour</td>
              </tr>
              <tr>
                <td>5</td>
                <td>{longWord}</td>
              </tr>
            </tbody>
          </table>
          <blockquote>Patience does most of the baking.</blockquote>
          <h4>A short command</h4>
          <pre>
            <code>bake --heat 230</code>
          </pre>
          <p>{longWord}</p>
        </DocumentText>
        <DocumentText />
      </Section>
      <Section title="Code block">
        <CodeBlock
          file="kitchen/ferment.js"
          code={recipe}
          lineNumbers
          onCopy={() => setCopied(true)}
          copied={copied}
        />
        <CodeBlock code="knead()" label="One line" />
        <CodeBlock code="" file="empty.txt" />
        <CodeBlock file={`${longWord}.md`} code={longWord} onCopy={() => {}} />
        <CodeBlock code={big} label="Five hundred steps" lineNumbers />
      </Section>
      <Section title="Lines of a change">
        <ChangeLines
          label="kitchen/soup.txt"
          lines={soup.map((line) =>
            line.kind !== "fold" && asked && line.after === asked.after
              ? {
                  ...line,
                  below: (
                    <CommentBeside
                      who="Rosemary Hill"
                      when="now"
                      text="Why?"
                      answerLabel="Answer the line"
                      onAnswer={() => {}}
                    />
                  ),
                }
              : line,
          )}
          onComment={setAsked}
        />
        <ChangeLines
          label="Side by side"
          split
          onComment={setAsked}
          canComment={(line) => line.after !== undefined}
          lines={[
            same(1, "pot = large"),
            { kind: "removed", before: 2, text: "add(salt, 30)" },
            { kind: "added", after: 2, text: "add(salt, 12)" },
            { kind: "added", after: 3, text: `add(herbs) // ${longWord}` },
            { kind: "gap", count: 12 },
            same(16, "taste()"),
          ]}
        />
        <ChangeLines
          label="One version"
          single
          lines={[
            { kind: "same", after: 1, text: "pot = small" },
            { kind: "added", after: 2, text: "add(salt, 12)" },
          ]}
        />
        <ChangeLines label="Nothing changed" lines={[]} />
        <ChangeLines
          label="One line changed"
          lines={[{ kind: "added", after: 1, text: "rest()" }]}
        />
        <div className={local.long}>
          <ChangeLines label="Long dough" lines={many} />
        </div>
      </Section>
      <Section title="Comments">
        <CommentBeside
          who="Sage Miller"
          when="2 days ago"
          text="Which salt goes in here?"
          state={resolved ? "resolved" : "open"}
          answers={answers}
          onAnswer={(text) =>
            setAnswers([...answers, { who: "Basil Green", text }])
          }
          onResolve={() => setResolved(true)}
        />
        <CommentBeside
          who="Basil Green"
          when="last week"
          text="The oven runs hot."
          state="resolved"
        />
        <CommentBeside
          who="Sage Miller"
          when="yesterday"
          text="Ten minutes is too short."
          state="outdated"
          note="These words have changed: “bake for ten minutes”"
          onResolve={() => {}}
          onAnswer={() => {}}
        />
        <CommentBeside who={longWord} when="now" text={longWord} />
      </Section>
      <Section title="Document with marked words and suggestions">
        <DocumentParts
          parts={newBread}
          marks={[{ id: "c", partId: "2", words: "a hot oven" }]}
          onMark={() => {}}
          onChoose={() => {}}
          below={(id) =>
            id === "2" && (
              <SuggestedText
                who="Sage Miller"
                why="It burns otherwise"
                kind="change"
                was={newBread[1]?.text ?? ""}
                text="Bake it in a warm oven for **forty** minutes."
                onAccept={() => {}}
                onReject={() => {}}
              />
            )
          }
        />
        <SuggestedText
          who="Basil Green"
          kind="remove"
          was={longWord}
          outdated
          onReject={() => {}}
        />
      </Section>
      <Section title="Two versions compared">
        <ComparedText before={oldBread} after={newBread} />
        <ComparedText before={oldBread} after={oldBread} onlyChanges />
      </Section>
      <Section title="Editor">
        <DocumentEditor
          label="Bread"
          text="Bake it."
          onSave={async (_, over) =>
            over ? undefined : { text: "Bake it for long.", who: "Sage" }
          }
          onClose={() => {}}
        />
        <DocumentEditor
          label="Bread that cannot be saved"
          text="Bake it."
          onSave={() => Promise.reject(new Error("offline"))}
          onClose={() => {}}
        />
      </Section>
    </div>
  );
}
