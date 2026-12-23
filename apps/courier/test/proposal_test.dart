import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/realtime/live_channel.dart';

import 'fakes.dart';
import 'widget_test.dart' show pumpApp, tapKey;

Future<Harness> proposed(WidgetTester tester, {String language = 'en'}) async {
  final h = await pumpApp(tester, language: language);
  h.backend.proposalJson = FakeBackend.routeProposalJson();
  h.live.emit(const LiveEvent('route_proposal', {'proposalId': 'prop-1'}));
  await tester.pumpAndSettle();
  return h;
}

void main() {
  testWidgets('a proposal shows what changes and is accepted', (tester) async {
    final h = await proposed(tester);
    expect(find.byKey(const Key('proposalCard')), findsOneWidget);
    expect(find.text('Add load RN-0007'), findsOneWidget);
    expect(find.text('Stops added: RN-0007'), findsOneWidget);
    expect(find.textContaining('Estimated impact: +1.8 km'), findsOneWidget);
    expect(find.text('2. RN-0007 · new'), findsOneWidget);
    expect(h.backend.answers, isEmpty);

    await tapKey(tester, const Key('acceptProposal'));
    expect(h.backend.answers.single.path, endsWith('/prop-1/accept'));
    expect(find.byKey(const Key('proposalCard')), findsNothing);
    expect(find.byKey(const Key('proposalEnded')), findsNothing);
  });

  testWidgets('declining sends the reason and the note', (tester) async {
    final h = await proposed(tester);
    await tapKey(tester, const Key('declineProposal'));
    await tapKey(tester, const Key('reason-no_capacity'));
    await tester.enterText(find.byKey(const Key('declineNote')), 'Trunk is full');
    await tapKey(tester, const Key('sendDecline'));
    expect(h.backend.answers.single.path, endsWith('/prop-1/decline'));
    expect(h.backend.answers.single.body, {'reason': 'no_capacity', 'note': 'Trunk is full'});
    expect(find.byKey(const Key('proposalCard')), findsNothing);
  });

  testWidgets('without connection the card and the typed note stay', (tester) async {
    final h = await proposed(tester);
    await tapKey(tester, const Key('declineProposal'));
    await tester.enterText(find.byKey(const Key('declineNote')), 'Trunk is full');
    h.backend.offline = true;
    await tapKey(tester, const Key('sendDecline'));
    expect(find.text('Trunk is full'), findsOneWidget);
    expect(find.textContaining('No connection'), findsOneWidget);
    expect(h.controller.proposal, isNotNull);

    h.backend.offline = false;
    await tapKey(tester, const Key('sendDecline'));
    expect(h.controller.proposal, isNull);
  });

  testWidgets('a stale answer says nothing was applied', (tester) async {
    final h = await proposed(tester);
    h.backend.proposalError = 'proposal_stale';
    await tapKey(tester, const Key('acceptProposal'));
    expect(find.textContaining('Nothing was applied'), findsOneWidget);
    expect(find.byKey(const Key('proposalCard')), findsNothing);
  });

  testWidgets('a withdrawn proposal is announced as such', (tester) async {
    final h = await proposed(tester);
    h.backend.proposalJson = null;
    h.live.emit(const LiveEvent('route_proposal', {'proposalId': 'prop-1'}));
    await tester.pumpAndSettle();
    expect(find.text('Dispatch withdrew the proposal'), findsOneWidget);
    expect(find.text('The route is unchanged.'), findsOneWidget);
  });

  testWidgets('other tabs point back to the pending proposal, in pt-BR', (tester) async {
    await proposed(tester, language: 'pt');
    await tapKey(tester, const Key('navAccount'));
    expect(find.byKey(const Key('proposalBanner')), findsOneWidget);
    await tester.tap(find.text('Ver proposta'));
    await tester.pumpAndSettle();
    expect(find.text('Aceitar mudança'), findsOneWidget);
  });
}
