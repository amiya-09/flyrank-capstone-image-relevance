// The words the guard treats as the same thing. The AI writes "corgi" or "grizzly bear" where a person
// types "dog" or "brown bear".
//
// Written by hand, on purpose. When the AI was asked for other names itself, it called a coyote a dog. A
// name that is missing here gets a good photo refused, which is safer than letting a wrong one through.
//
// There is no need to list a longer name that ends in the shorter one: "gray wolf" already counts as "wolf".
import type { SubjectNames } from "../services/subjectMatch.js";

export const SUBJECT_NAMES: SubjectNames = {
  // Each line is one thing with several names. It works in both directions.
  sameThing: [
    ["red fox", "vulpes vulpes"],
    ["arctic fox", "polar fox", "white fox", "vulpes lagopus"],
    ["gray wolf", "timber wolf", "canis lupus"],
    ["dog", "canis familiaris", "canis lupus familiaris"],
    ["cat", "felis catus"],
    ["brown bear", "ursus arctos"],
    ["red panda", "ailurus fulgens"],
    ["cyclist", "bicyclist"],
    ["tap", "faucet"],
    ["dripping tap", "dripping faucet", "leaking tap", "leaking faucet", "leaky tap", "leaky faucet"],
  ],

  // The names on the right are kinds of the one on the left. It works in one direction: a corgi is a dog,
  // but a photo of some dog is not good enough for a post about corgis. Words that also mean something
  // else, such as "boxer" and "shepherd", are left out or written in full.
  kinds: {
    dog: [
      "puppy", "hound", "retriever", "labrador", "spaniel", "terrier", "poodle", "corgi", "collie", "sheepdog",
      "bulldog", "husky", "malamute", "beagle", "dachshund", "pug", "rottweiler", "doberman", "dalmatian",
      "chihuahua", "pomeranian", "samoyed", "shiba inu", "mastiff", "great dane", "vizsla", "weimaraner",
      "schnauzer", "pinscher", "whippet", "greyhound", "shih tzu", "bichon frise", "saint bernard",
      "labradoodle", "goldendoodle", "cockapoo", "german shepherd", "australian shepherd", "irish setter",
      "english setter", "shorthaired pointer",
    ],
    cat: ["kitten", "tabby", "maine coon", "british shorthair"],
    "brown bear": ["grizzly bear", "grizzly", "kodiak bear"],
    // No "fawn": a post about deer means a grown one, and a post about fawns says so.
    deer: ["elk", "stag"],
    "sea turtle": ["loggerhead turtle", "leatherback turtle", "hawksbill turtle"],
    "home office": ["desk setup", "office desk", "computer desk", "workspace", "workstation"],
  },

  // These end in the name of something they are not.
  lookalikes: [
    "wild dog", "prairie dog", "raccoon dog", "hot dog", "corn dog",
    "prairie wolf", "maned wolf", "tasmanian wolf",
    "flying fox", "teddy bear", "koala bear", "gummy bear", "water bear",
    "red panda", "mouse deer", "bear cat", "sea lion", "mountain lion", "guinea pig", "sea horse",
  ],

  // Words that can follow a name without changing what the thing is: "mule deer buck", "wolf pack".
  extraWords: [
    "puppy", "pup", "kitten", "cub", "kit", "buck", "stag", "doe", "bull", "cow", "male", "female", "adult",
    "pack", "pair", "family", "herd", "group",
  ],

  // The same photo was labelled "person" in one run and "woman riding bicycle" in another. So for a person,
  // the label and the caption together may say what they are doing.
  people: {
    words: ["person", "man", "woman", "boy", "girl", "child"],
    doing: { cyclist: /\b(rides?|riding)\b[^.]*\b(bicycle|bike)\b|\bcycling\b/i },
  },
};
