<?php
/**
 * Weekend planner: the guided sales consultant every visitor is pointed to first.
 *
 * It runs in the browser (assets/js/consultant.js) with live availability and prices,
 * and uses one endpoint to email a guest their quote and tell the owner about the lead:
 *   POST /wp-json/gwh/v1/quote
 *
 * @package gasworks-house
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Data the planner needs on every page.
 */
function gwh_plan_config() {
	$faqs = array();
	foreach ( gwh_lines( 'faq', true ) as $faq ) {
		if ( '' !== $faq[0] && '' !== $faq[1] ) {
			$faqs[] = array( 'q' => $faq[0], 'a' => $faq[1] );
		}
	}
	$wa = gwh_whatsapp_url();
	return array(
		'cal'      => gwh_calendar_config(),
		'faqs'     => $faqs,
		'features' => array_slice( gwh_lines( 'features' ), 0, 4 ),
		'lines'    => array(
			'hen'  => gwh_mod( 'hen_intro' ),
			'stag' => gwh_mod( 'stag_intro' ),
		),
		'whatsapp' => $wa ? strtok( $wa, '?' ) : '',
		'email'    => gwh_mod( 'contact_email' ),
		'quoteUrl' => rest_url( 'gwh/v1/quote' ),
		'bookUrl'  => home_url( '/' ),
	);
}

function gwh_plan_routes() {
	register_rest_route( 'gwh/v1', '/quote', array(
		'methods'             => 'POST',
		'callback'            => 'gwh_rest_quote',
		'permission_callback' => '__return_true',
	) );
}
add_action( 'rest_api_init', 'gwh_plan_routes' );

/**
 * Link that reopens the booking form with the planner's choices filled in.
 */
function gwh_plan_link( $d ) {
	return add_query_arg( array_map( 'rawurlencode', array_filter( array(
		'plan_a' => $d['arrival'],
		'plan_d' => $d['departure'],
		'plan_g' => $d['guests'],
		'plan_p' => $d['party'],
		'plan_c' => $d['cruise_people'],
	) ) ), home_url( '/' ) ) . '#book';
}

function gwh_rest_quote( WP_REST_Request $req ) {
	gwh_no_cache();
	if ( '' !== trim( (string) $req->get_param( 'website' ) ) ) {
		return rest_ensure_response( array( 'ok' => true ) );
	}
	$key = 'gwh_ql_' . md5( gwh_rate_key() );
	if ( (int) get_transient( $key ) >= 5 ) {
		return gwh_rest_error( __( 'Too many requests. Please try again later or message us on WhatsApp.', 'gasworks-house' ), 429 );
	}

	$d = array(
		'name'          => sanitize_text_field( (string) $req->get_param( 'name' ) ),
		'email'         => sanitize_email( (string) $req->get_param( 'email' ) ),
		'arrival'       => sanitize_text_field( (string) $req->get_param( 'arrival' ) ),
		'departure'     => sanitize_text_field( (string) $req->get_param( 'departure' ) ),
		'guests'        => absint( $req->get_param( 'guests' ) ),
		'party'         => sanitize_text_field( (string) $req->get_param( 'party' ) ),
		'cruise_people' => gwh_cruise() ? absint( $req->get_param( 'cruise_people' ) ) : 0,
	);
	if ( ! in_array( $d['party'], array( 'Hen party', 'Stag party', 'Joint hen & stag', 'Other celebration' ), true ) ) {
		$d['party'] = 'Other celebration';
	}
	if ( '' === $d['name'] || ! is_email( $d['email'] ) ) {
		return gwh_rest_error( __( 'Please add your name and a valid email address.', 'gasworks-house' ) );
	}
	if ( ! gwh_is_date( $d['arrival'] ) || ! gwh_is_date( $d['departure'] ) || $d['departure'] <= $d['arrival'] || $d['arrival'] < gwh_today() ) {
		return gwh_rest_error( __( 'Please choose your dates again.', 'gasworks-house' ) );
	}
	if ( count( gwh_nights( $d['arrival'], $d['departure'] ) ) > 21 ) {
		return gwh_rest_error( __( 'For stays over three weeks, please message us directly.', 'gasworks-house' ) );
	}
	if ( $d['guests'] < 1 || $d['guests'] > gwh_max_guests() ) {
		/* translators: %d: maximum guests */
		return gwh_rest_error( sprintf( __( 'Group size must be between 1 and %d.', 'gasworks-house' ), gwh_max_guests() ) );
	}
	$d['cruise_people'] = min( $d['cruise_people'], $d['guests'] );

	$q     = gwh_quote( $d['arrival'], $d['departure'], $d['guests'], $d['cruise_people'] );
	$free  = gwh_is_available( $d['arrival'], $d['departure'] );
	$link  = gwh_plan_link( $d );
	$dates = gwh_nice_date( $d['arrival'] ) . ' → ' . gwh_nice_date( $d['departure'] ) . ' (' . $q['nights'] . ' nights)';

	$lines = array(
		'Here is your quote for Gasworks House.',
		'',
		'Occasion:   ' . $d['party'],
		'Dates:      ' . $dates,
		'Group:      ' . $d['guests'] . ' guests',
	);
	if ( $q['priced'] ) {
		$lines[] = 'House:      ' . gwh_money( $q['base'] + $q['extras'] );
		$lines[] = 'Cleaning:   ' . gwh_money( $q['cleaning'] );
		if ( $q['cruise'] ) {
			$cruise  = gwh_cruise();
			$lines[] = $cruise['name'] . ': ' . gwh_money( $q['cruise'] ) . ' (' . $d['cruise_people'] . ' people)';
		}
		$lines[] = 'Total:      ' . gwh_money( $q['total'] ) . ' (' . gwh_money( round( $q['total'] / $d['guests'], 2 ) ) . ' per person)';
		if ( gwh_payments_enabled() ) {
			$split   = gwh_payment_split( $q['total'], $d['arrival'] );
			$lines[] = 'To book:    ' . gwh_money( $split['now'] ) . ( $split['balance'] ? ' today, balance of ' . gwh_money( $split['balance'] ) . ' on ' . gwh_nice_date( $split['balance_date'] ) : ' (paid in full)' );
		}
	} else {
		$lines[] = 'Price:      we\'ll confirm the price for these dates.';
	}
	$summary = array_slice( $lines, 2 );
	$lines[] = '';
	$lines[] = $free
		? 'These dates were free when you asked, but they are not held until you book. Book them here:'
		: 'These dates have just been booked, sorry. Pick other dates here:';
	$lines[] = $link;
	$lines[] = '';
	$lines[] = 'Questions? Just reply to this email' . ( gwh_whatsapp_url() ? ' or message us on WhatsApp: ' . strtok( gwh_whatsapp_url(), '?' ) : '' ) . '.';

	gwh_mail_guest( $d, __( 'Your Gasworks House quote', 'gasworks-house' ), implode( "\n", $lines ) );

	wp_mail(
		gwh_owner_email(),
		sprintf( 'New lead: %s, %d guests, %s', $d['party'], $d['guests'], gwh_nice_date( $d['arrival'] ) ),
		"Someone used the weekend planner and asked for their quote by email.\n\n" .
		'Name:   ' . $d['name'] . "\nEmail:  " . $d['email'] . "\n\n" . implode( "\n", $summary ) .
		"\nDates free: " . ( $free ? 'yes' : 'no, already booked' ) .
		"\n\nThey haven't booked yet. A quick personal follow-up often wins the booking: just reply to this email.",
		array( 'Reply-To: ' . $d['name'] . ' <' . $d['email'] . '>' )
	);

	set_transient( $key, (int) get_transient( $key ) + 1, HOUR_IN_SECONDS );
	return rest_ensure_response( array( 'ok' => true, 'free' => $free ) );
}
