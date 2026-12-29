(function (root) {
  "use strict";
  const words = {
    one: 1,
    first: 1,
    two: 2,
    second: 2,
    three: 3,
    third: 3,
    four: 4,
    fourth: 4,
    five: 5,
    fifth: 5,
    six: 6,
    sixth: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    "\u0627\u0644\u0627\u0648\u0644": 1,
    "\u0627\u0644\u0627\u0648\u0644\u0649": 1,
    "\u0627\u0644\u062b\u0627\u0646\u064a": 2,
    "\u0627\u0644\u062b\u0627\u0646\u064a\u0629": 2,
    "\u0627\u0644\u062b\u0627\u0644\u062b": 3,
    "\u0627\u0644\u062b\u0627\u0644\u062b\u0629": 3,
  };
  const normalize = (text) =>
    String(text || "")
      .trim()
      .toLowerCase()
      .replace(/[\u064b-\u065f\u0670]/g, "")
      .replace(/[\u0623\u0625\u0622]/g, "\u0627")
      .replace(/[\u0660-\u0669]/g, (digit) =>
        String(
          "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(
            digit,
          ),
        ),
      )
      .replace(/\s+/g, " ");
  function resolve(text, templates) {
    const command = String(text || "")
      .trim()
      .match(
        /^(?:please\s+)?(?:use\s+(?:the\s+)?template|\u0627\u0633\u062a\u062e\u062f\u0645\s+(?:\u0627\u0644)?\u0642\u0627\u0644\u0628)\s+(?:(?:number|no\.?|\u0631\u0642\u0645)\s+)?(.+)$/iu,
      );
    if (!command) return null;
    const tail = command[1].trim();
    const normalized = normalize(tail);
    const token = normalized.split(/[\s,.:!\u061f?]/)[0];
    const number = /^\d+$/.test(token) ? Number(token) : words[token];
    let template = number
      ? templates.find((item) => item.number === number)
      : null;
    let consumed = tail.split(/[\s,.:!\u061f?]/)[0].length;
    if (!template && !number) {
      template = [...templates]
        .sort((a, b) => b.name.length - a.name.length)
        .find((item) => {
          const name = normalize(item.name);
          return (
            normalized === name ||
            normalized.startsWith(name + " ") ||
            normalized.startsWith(name + ",") ||
            normalized.startsWith(name + ".")
          );
        });
      if (template) consumed = template.name.length;
    }
    if (!template) return { found: false, requested: tail };
    const remaining = tail
      .slice(consumed)
      .replace(/^[\s,.:!]+/, "")
      .replace(/^(?:and|then)\s+/i, "")
      .trim();
    return { found: true, template, remaining };
  }
  root.OpenVoiceTemplateCommands = Object.freeze({ resolve, normalize });
})(window);
