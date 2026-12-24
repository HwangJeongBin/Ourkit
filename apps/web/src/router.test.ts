import { describe, expect, it } from "vitest";
import { matchRoute } from "./router";

describe("matchRoute", () => {
  it.each([
    ["/", { name: "home" }],
    ["/me", { name: "account" }],
    ["/demo", { name: "demo" }],
    ["/try", { name: "demo" }],
    ["/me/feedback", { name: "feedback", kind: null, spaceId: null, templateId: null, via: null }],
    [
      "/me/feedback?type=template&space=s1",
      { name: "feedback", kind: "template", spaceId: "s1", templateId: null, via: null },
    ],
    [
      "/me/feedback?type=nope",
      { name: "feedback", kind: null, spaceId: null, templateId: null, via: null },
    ],
    [
      "/me/feedback?type=fix&template=about-me&from=app&space=s1",
      { name: "feedback", kind: "fix", spaceId: "s1", templateId: "about-me", via: "app" },
    ],
    [
      "/me/feedback?type=fix&template=about-me&from=store",
      { name: "feedback", kind: "fix", spaceId: null, templateId: "about-me", via: "store" },
    ],
    // 템플릿이 없거나 사용자가 올린 앱이면 고쳐 주세요가 아님
    [
      "/me/feedback?type=fix",
      { name: "feedback", kind: null, spaceId: null, templateId: null, via: null },
    ],
    [
      "/me/feedback?type=fix&template=u-1&from=app",
      { name: "feedback", kind: null, spaceId: null, templateId: null, via: null },
    ],
    ["/login?next=%2Fs%2F1&error=x", { name: "login", next: "/s/1", error: "x" }],
    ["/i/tok", { name: "invite", token: "tok" }],
    ["/s/sp", { name: "space", spaceId: "sp" }],
    ["/s/sp/new", { name: "templates", spaceId: "sp", sort: "popular" }],
    ["/s/sp/new?sort=name", { name: "templates", spaceId: "sp", sort: "name" }],
    ["/s/sp/new?sort=nope", { name: "templates", spaceId: "sp", sort: "popular" }],
    ["/s/sp/new/about-me", { name: "newApp", spaceId: "sp", templateId: "about-me" }],
    ["/s/sp/ai", { name: "makeApp", spaceId: "sp" }],
    ["/a/ap", { name: "app", appId: "ap", standalone: false }],
    ["/a/ap/edit", { name: "editApp", appId: "ap" }],
    ["/a/ap/share", { name: "share", appId: "ap" }],
    ["/l/tk", { name: "link", token: "tk", standalone: false }],
    ["/p/tk", { name: "publicPage", token: "tk" }],
    ["/store", { name: "store", category: null, sort: "popular", spaceId: null }],
    [
      "/store?cat=family&sort=new&space=sp",
      { name: "store", category: "family", sort: "new", spaceId: "sp" },
    ],
    [
      "/store?cat=nope&sort=nope",
      { name: "store", category: null, sort: "popular", spaceId: null },
    ],
    ["/store/about-me", { name: "storeItem", templateId: "about-me", spaceId: null }],
    ["/store/about-me?space=sp", { name: "storeItem", templateId: "about-me", spaceId: "sp" }],
    ["/store/a/b", { name: "notFound" }],
    ["/run/a/ap", { name: "app", appId: "ap", standalone: true }],
    ["/run/l/tk", { name: "link", token: "tk", standalone: true }],
    ["/l/tk/extra", { name: "notFound" }],
    ["/run/x/1", { name: "notFound" }],
    ["/a/ap/unknown", { name: "notFound" }],
  ])("%s", (path, route) => {
    expect(matchRoute(path)).toEqual(route);
  });
});
