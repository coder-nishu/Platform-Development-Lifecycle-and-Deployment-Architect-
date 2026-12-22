/* Exam settings. You can edit this file in Notepad, or change the same values on the site's Settings page.
   Values saved on the Settings page win over this file until you press "Use the config file values" there. */
var EXAM_CONFIG = {
  siteName: "My Salesforce Exam Prep",

  /* Used for any certification not listed below. The site labels them "default, please check". */
  defaults: {
    practice: { questions: 60, minutes: 105, pass: 65 },
    topic:    { minutesPerQuestion: 1.75, pass: 65 },
    bank:     { questions: 20, minutesPerQuestion: 1.75, pass: 65 },
    topicWeights: {}
  },

  certifications: [
    {
      id: "platform-development-lifecycle-and-deployment-architect",
      name: "Platform Development Lifecycle and Deployment Architect",
      /* Other names this certification appears under in file titles or source addresses. */
      match: ["development-lifecycle-and-deployment-architect"],
      practice: { questions: 60, minutes: 105, pass: 65 },
      topic:    { minutesPerQuestion: 1.75, pass: 65 },
      bank:     { questions: 20, minutesPerQuestion: 1.75, pass: 65 },
      topicWeights: {
        "Application Lifecycle Management": 8,
        "Planning": 13,
        "System Design": 15,
        "Building": 14,
        "Deploying": 14,
        "Testing": 13,
        "Releasing": 13,
        "Operating": 10
      }
    }
  ]
};
if (typeof module === "object" && module.exports) module.exports = EXAM_CONFIG;
